import { statSync } from "node:fs";
import { dirname, join } from "node:path";
import { AGENTS_FILE, agentsBlockText } from "../agents-md";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { GIT_HOOK_NAMES, gitHookScript, hookManagerFile, MANAGED_MARKER } from "../hooks/git";
import { agentHooksText, hooksInText } from "../hooks/install";
import type { HookAdapter } from "../hooks/types";
import { USER_AGENTS, type UserAgent, userHookPath, userHooksInText, userHooksText } from "../hooks/user-hooks";
import { type UserManifest, userManifestOf, userManifestPath } from "../install/user-manifest";
import { USER_SKILL_LABELS, USER_SKILL_READERS, type UserSkill, userSkillPath } from "../install/user-skill";
import { needsTrust, trustedByEnvironment, trustStatus } from "../trust/status";
import { type SetupReader, SetupUnreadable } from "./reader";
import type { SetupFinding, SetupInput, SetupProbe } from "./types";

type HookFile = { name: string; path: string; text: string | null };

const USER_INSTALL = "ari install --scope user";
const HOOKS_ONLY = " --hooks";
const TRUST_COMMAND = "ari approve --config";
const BLOCK_COMMAND = "ari install";
const GIT_HOOKS_COMMAND = "ari install --git-hooks";
const HOOKS_DIRECTORY = "hooks";
const COMMON_CONFIG = "config";
const WORKTREE_CONFIG = "config.worktree";
const REDIRECTS = [/hookspath/i, /^\s*\[\s*include/im];
const OWNER_EXECUTE = 0o100;
const CLAUDE = "claude";
const CLAUDE_READERS: ReadonlySet<string> = new Set(["cursor", "copilot"]);

export const USER_HOOKS_PROBE: SetupProbe = { id: "user-hooks", run: userHooksFindings, scope: "user" };
export const USER_SKILL_PROBE: SetupProbe = { id: "user-skill", run: userSkillFindings, scope: "user" };
export const TRUST_PROBE: SetupProbe = { id: "trust", run: trustFindings, scope: "project" };
export const PROJECT_HOOKS_PROBE: SetupProbe = { id: "project-hooks", run: projectHooksFindings, scope: "project" };
export const AGENTS_BLOCK_PROBE: SetupProbe = { id: "agents-block", run: agentsBlockFindings, scope: "project" };
export const GIT_HOOKS_PROBE: SetupProbe = { id: "git-hooks", run: gitHooksFindings, scope: "project" };

function userHooksFindings(input: SetupInput, read: SetupReader): SetupFinding[] {
  const manifest = manifestOf(input, read);
  if (manifest === null) return [];
  const agents = manifest.agents.filter((agent) => input.agent === null || agent === input.agent);
  return agents.flatMap((agent) =>
    guarded(() => {
      const state = read.checked(userHookPath(agent, input.env), (text) => hooksState(agent, text));
      if (state === null) return [];
      const problem = `ari's user hooks for ${agentLabel(agent)} are ${state}`;
      return [{ command: repairCommand(manifest, input, read), id: USER_HOOKS_PROBE.id, problem, scope: "user" }];
    }),
  );
}

function userSkillFindings(input: SetupInput, read: SetupReader): SetupFinding[] {
  const manifest = manifestOf(input, read);
  if (manifest === null) return [];
  const places = manifest.skills.filter((skill) => input.agent === null || readsPlace(input.agent, skill));
  return places.flatMap((skill) =>
    guarded(() => {
      if (read.text(userSkillPath(skill, input.env)) !== null) return [];
      const orphan = readersIn(manifest, skill).length === 0;
      const tail = orphan ? ", and no agent that ~/.ari/user-install.json lists reads it" : "";
      const problem = `ari's user skill for ${USER_SKILL_LABELS[skill]} is missing${tail}`;
      return [{ command: repairCommand(manifest, input, read), id: USER_SKILL_PROBE.id, problem, scope: "user" }];
    }),
  );
}

function trustFindings({ env, workspace }: SetupInput): SetupFinding[] {
  if (workspace === null || trustedByEnvironment(env)) return [];
  const status = trustStatus(workspace.root, workspace.config);
  if (!needsTrust(status)) return [];
  const problem =
    status.state === "changed"
      ? "the commands in .ari/config.json changed since a person trusted them on this machine"
      : "no person has trusted the commands in .ari/config.json on this machine";
  return [{ command: TRUST_COMMAND, id: TRUST_PROBE.id, problem, scope: "project" }];
}

function projectHooksFindings(input: SetupInput, read: SetupReader): SetupFinding[] {
  const { agent, workspace } = input;
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
  if (workspace === null || adapter === undefined) return [];
  if (input.userCopy === true) return missingProjectHooks(adapter, workspace.root, read);
  const outdated = read.checked(
    join(workspace.root, adapter.file),
    (text) => hooksInText(adapter, text) && agentHooksText(adapter, text) !== text,
  );
  if (!outdated) return [];
  return [
    {
      command: `ari install --agent ${adapter.name} --hooks`,
      id: PROJECT_HOOKS_PROBE.id,
      problem: `ari's project hooks for ${adapter.label} are outdated`,
      scope: "project",
    },
  ];
}

function missingProjectHooks(adapter: HookAdapter, root: string, read: SetupReader): SetupFinding[] {
  const readers = CLAUDE_READERS.has(adapter.name) ? [adapter, ...HOOK_ADAPTERS.filter(isClaude)] : [adapter];
  const held = readers.some((reader) => read.checked(join(root, reader.file), (text) => hooksInText(reader, text)));
  if (held) return [];
  return [
    {
      command: `ari install --agent ${adapter.name} --hooks`,
      id: PROJECT_HOOKS_PROBE.id,
      problem: `this repository has no ari project hooks for ${adapter.label}, so nothing enforces ari's rules in this session`,
      scope: "project",
    },
  ];
}

function isClaude(adapter: HookAdapter): boolean {
  return adapter.name === CLAUDE;
}

function agentsBlockFindings({ workspace }: SetupInput, read: SetupReader): SetupFinding[] {
  if (workspace === null) return [];
  const outdated = read.checked(join(workspace.root, AGENTS_FILE), (text) => {
    if (text === null) return false;
    const next = agentsBlockText(text);
    return next !== text && !next.startsWith(text);
  });
  if (!outdated) return [];
  return [
    { command: BLOCK_COMMAND, id: AGENTS_BLOCK_PROBE.id, problem: "the AGENTS.md block is outdated", scope: "project" },
  ];
}

function gitHooksFindings({ workspace }: SetupInput, read: SetupReader): SetupFinding[] {
  if (workspace === null || hookManagerFile(workspace.root)) return [];
  const common = dirname(dirname(workspace.local));
  const configs = [join(common, COMMON_CONFIG), join(dirname(workspace.state), WORKTREE_CONFIG)];
  if (configs.some((path) => redirects(read.text(path)))) return [];
  const hooks: HookFile[] = GIT_HOOK_NAMES.map((name) => {
    const path = join(common, HOOKS_DIRECTORY, name);
    return { name, path, text: read.text(path) };
  });
  const managed = hooks.filter(({ text }) => text?.includes(MANAGED_MARKER) === true);
  if (managed.length === 0 || hooks.some(({ text }) => text !== null && !text.includes(MANAGED_MARKER))) return [];
  const problem =
    managed.length < hooks.length
      ? `only ${managed.map(({ name }) => name).join(", ")} of ari's git hooks is installed`
      : managed.some(({ name, text }) => text !== gitHookScript(name))
        ? "ari's git hooks are outdated"
        : managed.some(({ path }) => !executable(path))
          ? "ari's git hooks are not executable"
          : null;
  return problem === null ? [] : [{ command: GIT_HOOKS_COMMAND, id: GIT_HOOKS_PROBE.id, problem, scope: "project" }];
}

function manifestOf(input: SetupInput, read: SetupReader): UserManifest | null {
  return read.checked(userManifestPath(input.env), (text) => (text === null ? null : userManifestOf(JSON.parse(text))));
}

function hooksState(agent: UserAgent, text: string | null): "missing" | "outdated" | null {
  if (!userHooksInText(agent, text)) return "missing";
  return userHooksText(agent, text) === text ? null : "outdated";
}

function repairCommand(manifest: UserManifest, input: SetupInput, read: SetupReader): string {
  const extra = manifest.skills.flatMap((skill): UserAgent[] => {
    if (readersIn(manifest, skill).length > 0 || !missing(skill, input, read)) return [];
    const host = USER_SKILL_READERS[skill].find((reader) => reader === input.agent);
    return [host ?? USER_SKILL_READERS[skill][0] ?? "claude"];
  });
  const agents = USER_AGENTS.filter((agent) => manifest.agents.includes(agent) || extra.includes(agent));
  return `${USER_INSTALL} --agent ${agents.join(",")}${manifest.skills.length === 0 ? HOOKS_ONLY : ""}`;
}

function missing(skill: UserSkill, input: SetupInput, read: SetupReader): boolean {
  return guarded(() => [read.text(userSkillPath(skill, input.env)) === null]).includes(true);
}

function readersIn(manifest: UserManifest, skill: UserSkill): UserAgent[] {
  return USER_SKILL_READERS[skill].filter((reader) => manifest.agents.includes(reader));
}

function readsPlace(agent: string, skill: UserSkill): boolean {
  return USER_SKILL_READERS[skill].some((reader) => reader === agent);
}

function agentLabel(agent: string): string {
  return HOOK_ADAPTERS.find((adapter) => adapter.name === agent)?.label ?? agent;
}

function redirects(text: string | null): boolean {
  return text !== null && REDIRECTS.some((pattern) => pattern.test(text));
}

function executable(path: string): boolean {
  return (statSync(path).mode & OWNER_EXECUTE) !== 0;
}

function guarded<T>(find: () => T[]): T[] {
  try {
    return find();
  } catch (error) {
    if (error instanceof SetupUnreadable) return [];
    throw error;
  }
}
