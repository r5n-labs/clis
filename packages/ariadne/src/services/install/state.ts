import { existsSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { agentRoles } from "../../domain/agents-config";
import { availablePacks } from "../../domain/packs";
import type { AriConfig } from "../../domain/types";
import { detectBinary } from "../agents/detect";
import { AGENT_PRESETS } from "../agents/presets";
import { AGENTS_FILE, agentsBlockText } from "../agents-md";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { gitHookManager, gitHooksDirectory, gitHooksInstalled, planGitHooks } from "../hooks/git";
import { agentHooksInstalled, agentHooksText } from "../hooks/install";
import { settingsText } from "../hooks/settings-file";
import { type ManagedFile, managedState } from "../integrations/managed-file";
import { displayPath, INSTALL_SCOPES, type InstallScope, type ScopeBase, scopeBase } from "../integrations/scope";
import { MCP_TARGETS, mcpManagedFile } from "../mcp/install";
import { SKILL_TARGETS, skillManagedFile, skillTarget } from "../skills/install";
import { SKILLS } from "../skills/registry";
import { skillStates } from "../skills/status";
import { ARI_DIRECTORY, CONFIG_PATH, listProjectPacks, readConfig, stateDirectory } from "../store";
import { AGENTS_MD_TARGET, GIT_TARGET, INSTALL_AGENT_NAMES, targetId } from "./planner";
import type {
  AgentInfo,
  AgentKind,
  InstallAgent,
  InstallState,
  Problem,
  TargetPart,
  TargetState,
  TargetStatus,
} from "./types";

const AGENT_BINARIES: Readonly<Record<InstallAgent, readonly string[]>> = {
  claude: ["claude"],
  codex: ["codex"],
  copilot: ["copilot"],
  cursor: ["cursor-agent", "cursor"],
  gemini: ["gemini"],
};
const BLOCK_BEGIN = "<!-- ari:begin -->";
const FILE_ERRORS: ReadonlySet<string> = new Set(["EACCES", "EISDIR", "ELOOP", "ENOTDIR", "EPERM"]);

type Scopes = Partial<Record<InstallScope, ScopeBase>>;

export async function detectInstallState(root: string, known?: AriConfig | null): Promise<InstallState> {
  const initialised = existsSync(join(root, CONFIG_PATH));
  const config = known !== undefined ? known : initialised ? readConfig(root) : null;
  const projectPacks = existsSync(join(root, ARI_DIRECTORY)) ? listProjectPacks(root) : [];
  const scopes = { project: await projectScope(root), user: await scopeBase("user", root) };
  const [agents, manager, hooksDirectory] = await Promise.all([
    Promise.all(INSTALL_AGENT_NAMES.map(detectAgentInfo)),
    gitHookManager(root),
    gitHooksDirectory(root),
  ]);
  const targets = [
    ...(initialised ? [agentsMdState(root)] : []),
    ...HOOK_ADAPTERS.map((adapter) =>
      fileState(
        targetId("hooks", installAgent(adapter.name)),
        installAgent(adapter.name),
        "hooks",
        "project",
        adapter.file,
        () => agentHooksInstalled(root, adapter),
        () => agentHooksText(adapter, settingsText(root, adapter.file)) === settingsText(root, adapter.file),
      ),
    ),
    ...managedStates("mcp", scopes),
    ...managedStates("skill", scopes),
    ...(manager === null ? [await gitState(root, hooksDirectory)] : []),
  ];
  return {
    agents,
    configured: configuredAgents(config),
    gitHooksDirectory: hooksDirectory,
    hookManager: manager,
    initialised,
    pack: config?.pack ?? null,
    packs: availablePacks(projectPacks).map(({ description, name }) => ({ description, name })),
    root,
    routing: {
      review:
        config?.review.agent === undefined ? null : { agent: config.review.agent, model: config.review.model ?? null },
      reviewCommand: config?.review.command ?? null,
      task: config?.routing.default ?? null,
    },
    targets,
  };
}

export async function detectUserTargets(cwd: string): Promise<TargetState[]> {
  const scopes: Scopes = { user: await scopeBase("user", cwd) };
  return [...managedStates("mcp", scopes), ...managedStates("skill", scopes)];
}

async function detectAgentInfo(agent: InstallAgent): Promise<AgentInfo> {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
  const mcp = MCP_TARGETS.find((candidate) => candidate.agent === agent);
  const skill = SKILL_TARGETS.find((candidate) => candidate.agent === agent);
  const binaries = AGENT_BINARIES[agent];
  const found = await detectBinary(binaries);
  const kinds: AgentKind[] = [
    ...(adapter === undefined ? [] : (["hooks"] as const)),
    ...(mcp === undefined ? [] : (["mcp"] as const)),
    ...(skill === undefined ? [] : (["skill"] as const)),
  ];
  const userScope: AgentKind[] = [
    ...(mcp?.user == null ? [] : (["mcp"] as const)),
    ...(skill?.user == null ? [] : (["skill"] as const)),
  ];
  return {
    agent,
    binaries,
    kinds,
    label: adapter?.label ?? agent,
    path: found.path,
    preset: AGENT_PRESETS.some((preset) => preset.name === agent),
    support: adapter?.support ?? "partial",
    userScope,
    version: found.version,
  };
}

function managedStates(kind: "mcp" | "skill", scopes: Scopes): TargetState[] {
  const targets: readonly { agent: string; project: string | null; user: string | null }[] =
    kind === "mcp" ? MCP_TARGETS : SKILL_TARGETS;
  return targets.flatMap((target) =>
    INSTALL_SCOPES.flatMap((scope) => {
      const base = scopes[scope];
      if (target[scope] === null || base === undefined) return [];
      const agent = installAgent(target.agent);
      return [kind === "mcp" ? mcpState(agent, scope, base) : skillsState(agent, scope, base)];
    }),
  );
}

function mcpState(agent: InstallAgent, scope: InstallScope, base: ScopeBase): TargetState {
  const target = MCP_TARGETS.find((candidate) => candidate.agent === agent);
  if (target === undefined) throw new Error(`ari has no mcp target for ${agent}`);
  const managed = mcpManagedFile(target, base);
  const current = () =>
    managed.install(settingsText(managed.base, managed.file)) === settingsText(managed.base, managed.file);
  return fileState(targetId("mcp", agent), agent, "mcp", scope, managed.file, () => managedState(managed), current);
}

function skillsState(agent: InstallAgent, scope: InstallScope, base: ScopeBase): TargetState {
  const target = skillTarget(agent);
  const files: ManagedFile[] = SKILLS.map((skill) => skillManagedFile(target, base, skill));
  const installed = () => files.some((managed) => managedState(managed));
  const current = () =>
    files
      .map((managed) => {
        const text = settingsText(managed.base, managed.file);
        return managed.install(text) === text;
      })
      .every(Boolean);
  const state = fileState(targetId("skill", agent), agent, "skill", scope, target[scope], installed, current);
  return { ...state, parts: skillParts(agent, base) };
}

function skillParts(agent: InstallAgent, base: ScopeBase): TargetPart[] {
  const found = attempt(() => skillStates(skillTarget(agent), base), "");
  return (found.value ?? []).map((state) => ({ name: state.skill, status: statusOf(state.installed, state.current) }));
}

function fileState(
  id: string,
  agent: InstallAgent,
  kind: AgentKind,
  scope: ScopeBase["scope"],
  file: string,
  installed: () => boolean,
  current: () => boolean,
): TargetState {
  const base = { agent, file: displayPath(scope, file), id, kind, scope };
  const found = attempt(installed, base.file);
  if (found.problem !== null) return { ...base, problem: found.problem, status: "outdated" };
  const present = found.value === true;
  const checked = attempt(current, base.file);
  if (checked.problem !== null) return { ...base, problem: checked.problem, status: present ? "outdated" : "missing" };
  return { ...base, problem: null, status: statusOf(present, checked.value === true) };
}

function agentsMdState(root: string): TargetState {
  const base = {
    agent: null,
    file: AGENTS_FILE,
    id: AGENTS_MD_TARGET,
    kind: "config" as const,
    scope: "project" as const,
  };
  const read = attempt(() => settingsText(root, AGENTS_FILE), AGENTS_FILE);
  if (read.problem !== null) return { ...base, problem: read.problem, status: "outdated" };
  const text = read.value;
  const present = (text ?? "").includes(BLOCK_BEGIN);
  const checked = attempt(() => agentsBlockText(text) === text, AGENTS_FILE);
  if (checked.problem !== null) return { ...base, problem: checked.problem, status: "outdated" };
  return { ...base, problem: null, status: statusOf(present, checked.value === true) };
}

async function gitState(root: string, directory: string): Promise<TargetState> {
  const base = { agent: null, file: directory, id: GIT_TARGET, kind: "git" as const, scope: "project" as const };
  const found = await attemptAsync(() => gitHooksInstalled(root), directory);
  if (found.problem !== null) return { ...base, problem: found.problem, status: "outdated" };
  const installed = found.value === true;
  try {
    const planned = await planGitHooks(root);
    return {
      ...base,
      problem: null,
      status: statusOf(
        installed,
        planned.every((file) => file.action === "unchanged"),
      ),
    };
  } catch (error) {
    return { ...base, problem: problemOf(error, directory), status: installed ? "outdated" : "missing" };
  }
}

function configuredAgents(config: AriConfig | null): InstallState["configured"] {
  if (config === null) return [];
  return Object.entries(config.agents)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, agent]) => ({ model: agent.model ?? null, name, roles: agentRoles(agent) }));
}

async function projectScope(root: string): Promise<ScopeBase> {
  return { base: root, receipts: await stateDirectory(root), scope: "project" };
}

function statusOf(installed: boolean, current: boolean): TargetStatus {
  if (!installed) return "missing";
  return current ? "current" : "outdated";
}

function attempt<T>(read: () => T, file: string): { value: T | null; problem: Problem | null } {
  try {
    return { problem: null, value: read() };
  } catch (error) {
    return { problem: problemOf(error, file), value: null };
  }
}

async function attemptAsync<T>(
  read: () => Promise<T>,
  file: string,
): Promise<{ value: T | null; problem: Problem | null }> {
  try {
    return { problem: null, value: await read() };
  } catch (error) {
    return { problem: problemOf(error, file), value: null };
  }
}

function problemOf(error: unknown, file: string): Problem {
  if (error instanceof Exit) return { hint: error.hint ?? "", message: error.message };
  const code = (error as NodeJS.ErrnoException).code;
  if (error instanceof Error && typeof code === "string" && FILE_ERRORS.has(code)) {
    return {
      hint: `Check that ${file} is a readable file, then run the command again`,
      message: `${file} cannot be read (${code})`,
    };
  }
  throw error;
}

function installAgent(name: string): InstallAgent {
  const agent = INSTALL_AGENT_NAMES.find((candidate) => candidate === name);
  if (agent !== undefined) return agent;
  throw new Error(`ari has no install support for ${name}`);
}
