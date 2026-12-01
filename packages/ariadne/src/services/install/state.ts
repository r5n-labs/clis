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
import { gitHookManager, gitHooksDirectory, planGitHooks } from "../hooks/git";
import { agentHooksText } from "../hooks/install";
import { listHookAgents } from "../hooks/registry";
import { settingsText } from "../hooks/settings-file";
import type { ManagedFile } from "../integrations/managed-file";
import { displayPath, type ScopeBase, scopeBase } from "../integrations/scope";
import { MCP_TARGETS, mcpManagedFile, mcpSummaries } from "../mcp/install";
import { SKILL_TARGETS, skillManagedFile, skillSummaries } from "../skills/install";
import { ARI_DIRECTORY, CONFIG_PATH, listProjectPacks, readConfig, stateDirectory } from "../store";
import { AGENTS_MD_TARGET, GIT_TARGET, INSTALL_AGENT_NAMES, targetId } from "./planner";
import type { AgentInfo, AgentKind, InstallAgent, InstallState, Problem, TargetState, TargetStatus } from "./types";

const AGENT_BINARIES: Readonly<Record<InstallAgent, readonly string[]>> = {
  claude: ["claude"],
  codex: ["codex"],
  copilot: ["copilot"],
  cursor: ["cursor-agent", "cursor"],
  gemini: ["gemini"],
};
const BLOCK_BEGIN = "<!-- ari:begin -->";

type Scopes = { project: ScopeBase; user: ScopeBase };

export async function detectInstallState(root: string): Promise<InstallState> {
  const initialised = existsSync(join(root, CONFIG_PATH));
  const config = initialised ? readConfig(root) : null;
  const projectPacks = existsSync(join(root, ARI_DIRECTORY)) ? listProjectPacks(root) : [];
  const scopes = { project: await projectScope(root), user: await scopeBase("user", root) };
  const [agents, manager, hooksDirectory, hookRows] = await Promise.all([
    Promise.all(INSTALL_AGENT_NAMES.map(detectAgentInfo)),
    gitHookManager(root),
    gitHooksDirectory(root),
    listHookAgents(root),
  ]);
  const installedHooks = new Set(hookRows.filter((row) => row.installed).map((row) => row.agent));
  const targets = [
    ...(initialised ? [agentsMdState(root)] : []),
    ...HOOK_ADAPTERS.map((adapter) =>
      fileState(
        targetId("hooks", installAgent(adapter.name)),
        installAgent(adapter.name),
        "hooks",
        "project",
        adapter.file,
        installedHooks.has(adapter.name),
        () => agentHooksText(adapter, settingsText(root, adapter.file)) === settingsText(root, adapter.file),
      ),
    ),
    ...managedStates("mcp", scopes),
    ...managedStates("skill", scopes),
    ...(manager === null ? [await gitState(root, installedHooks.has(GIT_TARGET), hooksDirectory)] : []),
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
  const summaries =
    kind === "mcp" ? mcpSummaries(scopes.project, scopes.user) : skillSummaries(scopes.project, scopes.user);
  return summaries.flatMap((summary) =>
    summary.files.map((file) => {
      const agent = installAgent(summary.agent);
      const managed = managedFileOf(kind, agent, scopes[file.scope]);
      const current = () =>
        managed.install(settingsText(managed.base, managed.file)) === settingsText(managed.base, managed.file);
      return fileState(targetId(kind, agent), agent, kind, file.scope, managed.file, file.installed, current);
    }),
  );
}

function managedFileOf(kind: "mcp" | "skill", agent: InstallAgent, scope: ScopeBase): ManagedFile {
  if (kind === "mcp") {
    const target = MCP_TARGETS.find((candidate) => candidate.agent === agent);
    if (target !== undefined) return mcpManagedFile(target, scope);
  }
  const target = SKILL_TARGETS.find((candidate) => candidate.agent === agent);
  if (target !== undefined) return skillManagedFile(target, scope);
  throw new Error(`ari has no ${kind} target for ${agent}`);
}

function fileState(
  id: string,
  agent: InstallAgent,
  kind: AgentKind,
  scope: ScopeBase["scope"],
  file: string,
  installed: boolean,
  current: () => boolean,
): TargetState {
  const base = { agent, file: displayPath(scope, file), id, kind, scope };
  const checked = attempt(current);
  if (checked.problem !== null)
    return { ...base, problem: checked.problem, status: installed ? "outdated" : "missing" };
  return { ...base, problem: null, status: statusOf(installed, checked.value === true) };
}

function agentsMdState(root: string): TargetState {
  const text = settingsText(root, AGENTS_FILE);
  const base = {
    agent: null,
    file: AGENTS_FILE,
    id: AGENTS_MD_TARGET,
    kind: "config" as const,
    scope: "project" as const,
  };
  const present = (text ?? "").includes(BLOCK_BEGIN);
  const checked = attempt(() => agentsBlockText(text) === text);
  if (checked.problem !== null) return { ...base, problem: checked.problem, status: "outdated" };
  return { ...base, problem: null, status: statusOf(present, checked.value === true) };
}

async function gitState(root: string, installed: boolean, directory: string): Promise<TargetState> {
  const base = { agent: null, file: directory, id: GIT_TARGET, kind: "git" as const, scope: "project" as const };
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
    return { ...base, problem: problemOf(error), status: installed ? "outdated" : "missing" };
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

function attempt<T>(read: () => T): { value: T | null; problem: Problem | null } {
  try {
    return { problem: null, value: read() };
  } catch (error) {
    return { problem: problemOf(error), value: null };
  }
}

function problemOf(error: unknown): Problem {
  if (error instanceof Exit) return { hint: error.hint ?? "", message: error.message };
  throw error;
}

function installAgent(name: string): InstallAgent {
  const agent = INSTALL_AGENT_NAMES.find((candidate) => candidate === name);
  if (agent !== undefined) return agent;
  throw new Error(`ari has no install support for ${name}`);
}
