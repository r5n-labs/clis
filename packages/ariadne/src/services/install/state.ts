import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Exit, errorCode } from "@r5n/cli-core";
import { agentRoles } from "../../domain/agents-config";
import { availablePacks } from "../../domain/packs";
import type { AriConfig } from "../../domain/types";
import { detectBinary } from "../agents/detect";
import { AGENT_PRESETS } from "../agents/presets";
import { AGENTS_FILE, agentsBlockText, BLOCK_BEGIN } from "../agents-md";
import { requiresSigning } from "../decisions/policy";
import { hiddenInstructions } from "../doctor/instructions";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { gitHookManager, gitHooksDirectory, gitHooksInstalled, planGitHooks } from "../hooks/git";
import { agentHooksInstalled, agentHooksText, settingsPending } from "../hooks/install";
import { settingsText } from "../hooks/settings-file";
import { claudeStateServers } from "../legacy/claude-state";
import { detectLegacy } from "../legacy/detect";
import { throughLink } from "../paths";
import { runGit } from "../repo";
import { ARI_DIRECTORY, CONFIG_PATH, listProjectPacks, readConfig } from "../store";
import { AGENTS_MD_TARGET, GIT_TARGET, INSTALL_AGENT_NAMES, targetId } from "./planner";
import type {
  AgentInfo,
  AgentKind,
  InstallAgent,
  InstallState,
  LegacyState,
  Problem,
  TargetState,
  TargetStatus,
} from "./types";

export const AGENT_BINARIES: Readonly<Record<InstallAgent, readonly string[]>> = {
  claude: ["claude"],
  codex: ["codex"],
  copilot: ["copilot"],
  cursor: ["cursor-agent", "cursor"],
  gemini: ["gemini"],
};
const FILE_ERRORS: ReadonlySet<string> = new Set(["EACCES", "EISDIR", "ELOOP", "ENOTDIR", "EPERM"]);
const NUL = "\0";
const PATH_SEPARATOR = "/";
const MODE_END = " ";
const PATH_START = "\t";
const GITLINK_MODE = "160000";
const CHECK_IGNORE_EXIT_CODES: readonly number[] = [0, 1];

type IndexEntry = { mode: string; path: string };

export async function detectInstallState(root: string, known?: AriConfig | null): Promise<InstallState> {
  const initialised = existsSync(join(root, CONFIG_PATH));
  const config = known !== undefined ? known : initialised ? readableConfig(root) : null;
  const projectPacks = existsSync(join(root, ARI_DIRECTORY)) ? listProjectPacks(root) : [];
  const [agents, manager, hooksDirectory, untracked] = await Promise.all([
    Promise.all(INSTALL_AGENT_NAMES.map(detectAgentInfo)),
    gitHookManager(root),
    gitHooksDirectory(root),
    untrackedFiles(
      root,
      HOOK_ADAPTERS.map((adapter) => adapter.file),
    ),
  ]);
  const targets = [
    ...(initialised ? [agentsMdState(root)] : []),
    ...HOOK_ADAPTERS.map((adapter) => {
      const agent = installAgent(adapter.name);
      const state = fileState(
        targetId("hooks", agent),
        agent,
        "hooks",
        adapter.file,
        () => agentHooksInstalled(root, adapter),
        () => agentHooksText(adapter, settingsText(root, adapter.file)) === settingsText(root, adapter.file),
      );
      const pending = attempt(() => settingsPending(adapter, settingsText(root, adapter.file)), adapter.file);
      const marked = untracked.has(adapter.file) ? { ...state, untracked: true } : state;
      return pending.value === true ? { ...marked, settingsPending: true } : marked;
    }),
    ...(manager === null ? [await gitState(root, hooksDirectory)] : []),
  ];
  return {
    agents,
    configInvalid: initialised && config === null,
    configured: configuredAgents(config),
    gitHooksDirectory: hooksDirectory,
    hookManager: manager,
    initialised,
    instructions: hiddenInstructions(root),
    legacy: detectLegacyState(root),
    pack: config?.pack ?? null,
    packs: availablePacks(projectPacks).map(({ description, name }) => ({ description, name })),
    root,
    routing: {
      review:
        config?.review.agent === undefined ? null : { agent: config.review.agent, model: config.review.model ?? null },
      reviewCommand: config?.review.command ?? null,
      task: config?.routing.default ?? null,
    },
    runSetup: config?.run.setup ?? [],
    signingRequired: requiresSigning(config),
    targets,
  };
}

async function untrackedFiles(root: string, files: readonly string[]): Promise<ReadonlySet<string>> {
  const links = new Map<string, boolean>();
  const reachable = files.filter((file) => checkable(root, file, links));
  if (reachable.length === 0) return new Set();
  const entries = await indexEntries(root, reachable);
  const tracked = new Set(entries.map((entry) => entry.path));
  const submodules = entries.filter((entry) => entry.mode === GITLINK_MODE).map((entry) => entry.path);
  const candidates = reachable.filter(
    (file) => !tracked.has(file) && !submodules.some((path) => file.startsWith(`${path}${PATH_SEPARATOR}`)),
  );
  if (candidates.length === 0) return new Set();
  const ignored = await runGit(root, ["check-ignore", "-z", "--stdin"], {
    allowedExitCodes: CHECK_IGNORE_EXIT_CODES,
    stdin: candidates.map((file) => `${file}${NUL}`).join(""),
  });
  const skipped = new Set(nulRecords(ignored.stdout));
  return new Set(candidates.filter((file) => !skipped.has(file)));
}

function checkable(root: string, file: string, links: Map<string, boolean>): boolean {
  try {
    return !throughLink(root, file, links);
  } catch (error) {
    const code = errorCode(error);
    if (code !== undefined && FILE_ERRORS.has(code)) return false;
    throw error;
  }
}

async function indexEntries(root: string, files: readonly string[]): Promise<IndexEntry[]> {
  const tops = [...new Set(files.map((file) => file.split(PATH_SEPARATOR)[0] ?? file))];
  const listed = await runGit(root, ["ls-files", "-z", "--stage", "--", ...tops]);
  return nulRecords(listed.stdout).map((record) => ({
    mode: record.slice(0, record.indexOf(MODE_END)),
    path: record.slice(record.indexOf(PATH_START) + 1),
  }));
}

function nulRecords(output: string): string[] {
  return output.split(NUL).filter((record) => record.length > 0);
}

function readableConfig(root: string): AriConfig | null {
  try {
    return readConfig(root);
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

export function detectLegacyState(root: string | null): LegacyState {
  return {
    claude: claudeStateServers(),
    project: root === null ? { mcp: [], scope: "project", skills: [] } : detectLegacy(root, "project"),
    user: detectLegacy(homedir(), "user"),
  };
}

async function detectAgentInfo(agent: InstallAgent): Promise<AgentInfo> {
  const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
  const binaries = AGENT_BINARIES[agent];
  const found = await detectBinary(binaries);
  const kinds: AgentKind[] = adapter === undefined ? [] : ["hooks"];
  return {
    agent,
    binaries,
    binary: found.path === null ? null : found.binary,
    kinds,
    label: adapter?.label ?? agent,
    path: found.path,
    preset: AGENT_PRESETS.some((preset) => preset.name === agent),
    support: adapter?.support ?? "partial",
    version: found.version,
  };
}

function fileState(
  id: string,
  agent: InstallAgent,
  kind: AgentKind,
  file: string,
  installed: () => boolean,
  current: () => boolean,
): TargetState {
  const base = { agent, file, id, kind, scope: "project" as const };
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
  const code = errorCode(error);
  if (error instanceof Error && code !== undefined && FILE_ERRORS.has(code)) {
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
