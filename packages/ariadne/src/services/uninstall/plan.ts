import { UsageError } from "@r5n/cli-core";
import { HOOK_ADAPTERS } from "../hooks/adapters";
import { planGitHookRemoval } from "../hooks/git";
import { agentHooksFile } from "../hooks/install";
import { readReceipt } from "../hooks/install-receipt";
import { recordedKeys } from "../hooks/settings-keys";
import { INSTALL_AGENT_NAMES } from "../install/planner";
import type { InstallAgent } from "../install/types";
import { managedState, type RemovableFile } from "../integrations/managed-file";
import { type InstallScope, type ScopeBase, scopeBase } from "../integrations/scope";
import { CLAUDE_USER_MCP_REMOVAL, legacyMcpFile, legacyMcpTarget } from "../legacy/mcp";
import { legacySkillFiles, legacySkillTarget } from "../legacy/skills";
import { stateDirectory } from "../store";
import type { UninstallKind, UninstallPlan, UninstallSelection, UninstallTarget } from "./types";

export type UninstallBases = Partial<Record<InstallScope, ScopeBase>>;

type AgentKind = Exclude<UninstallKind, "git">;

const PROJECT_KINDS: readonly UninstallKind[] = ["git", "skill", "mcp", "hooks"];
const USER_KINDS: readonly UninstallKind[] = ["skill", "mcp"];
const REPOSITORY_ONLY: ReadonlySet<UninstallKind> = new Set(["hooks", "git"]);
const REMOVAL_ORDER: readonly InstallAgent[] = [...INSTALL_AGENT_NAMES].reverse();
const NOT_HERE = "ari does not write this";
const USER_MCP_REMOVAL: Partial<Record<InstallAgent, string>> = {
  claude: `Claude Code keeps user-scope MCP servers itself; run '${CLAUDE_USER_MCP_REMOVAL}'`,
};

export async function uninstallBases(root: string | null, scope: InstallScope): Promise<UninstallBases> {
  if (scope === "user") return { user: await scopeBase("user", process.cwd()) };
  if (root === null) throw new Error("A project-scope uninstall needs a repository root");
  return { project: { base: root, receipts: await stateDirectory(root), scope } };
}

export function requireScopeFits(selection: UninstallSelection): void {
  if (selection.scope !== "user" || selection.kinds === undefined) return;
  if (![...selection.kinds].some((kind) => REPOSITORY_ONLY.has(kind))) return;
  throw new UsageError(
    "--hooks and --git-hooks belong to a repository, so they cannot go with --scope user",
    "Use --mcp or --skills with --scope user, or drop --scope",
  );
}

export async function planUninstall(
  root: string | null,
  selection: UninstallSelection,
  bases: UninstallBases,
): Promise<UninstallPlan> {
  const { scope } = selection;
  const order = scope === "user" ? USER_KINDS : PROJECT_KINDS;
  const targets: UninstallTarget[] = [];
  for (const kind of order.filter((candidate) => selection.kinds?.has(candidate) ?? true)) {
    targets.push(...(kind === "git" ? await gitTargets(root, selection) : agentTargets(kind, root, selection, bases)));
  }
  return { scope, targets };
}

function agentTargets(
  kind: AgentKind,
  root: string | null,
  selection: UninstallSelection,
  bases: UninstallBases,
): UninstallTarget[] {
  const { agents, scope } = selection;
  const base = bases[scope];
  if (base === undefined) return [];
  return REMOVAL_ORDER.filter((agent) => agents?.includes(agent) ?? true).flatMap((agent): UninstallTarget[] => {
    const file = fileOf(kind, agent, scope);
    if (file === undefined) return [];
    const target = { agent, kind, scope };
    if (file === null) return agents === undefined ? [] : [{ ...target, skip: unsupported(kind, agent, scope) }];
    const present = attempt(() => installed(kind, agent, root, base), true);
    return present || agents !== undefined ? [{ ...target, skip: null }] : [];
  });
}

async function gitTargets(root: string | null, selection: UninstallSelection): Promise<UninstallTarget[]> {
  const named = selection.kinds?.has("git") === true;
  if (root === null || (selection.agents !== undefined && !named)) return [];
  const present = (await planGitHookRemoval(root)).some(({ action }) => action === "removed");
  return present || named ? [{ agent: null, kind: "git", scope: "project", skip: null }] : [];
}

export function fileOf(kind: AgentKind, agent: InstallAgent, scope: InstallScope): string | null | undefined {
  switch (kind) {
    case "hooks": {
      const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
      return adapter === undefined ? undefined : scope === "project" ? adapter.file : null;
    }
    case "mcp":
      return legacyMcpTarget(agent)?.[scope];
    case "skill":
      return legacySkillTarget(agent)?.directory;
  }
}

function unsupported(kind: AgentKind, agent: InstallAgent, scope: InstallScope): string {
  if (kind === "mcp") return USER_MCP_REMOVAL[agent] ?? `${NOT_HERE} ${agent}'s ${scope}-scope MCP configuration`;
  return `${NOT_HERE} ${agent}'s ${scope}-scope ${kind}`;
}

function installed(kind: AgentKind, agent: InstallAgent, root: string | null, base: ScopeBase): boolean {
  switch (kind) {
    case "mcp": {
      const target = legacyMcpTarget(agent);
      const file = target === undefined ? null : legacyMcpFile(target, base);
      return file !== null && leftBehind(file);
    }
    case "skill": {
      const target = legacySkillTarget(agent);
      return target !== undefined && legacySkillFiles(target, base).some(leftBehind);
    }
    case "hooks": {
      const adapter = HOOK_ADAPTERS.find((candidate) => candidate.name === agent);
      if (root === null || adapter === undefined) return false;
      const keys = Object.keys(recordedKeys(base.receipts, adapter.file)).length > 0;
      return leftBehind(agentHooksFile(root, adapter, base.receipts)) || keys;
    }
  }
}

function leftBehind(file: RemovableFile): boolean {
  return managedState(file) || readReceipt(file.receipts.directory, file.file, file.receipts.store) !== null;
}

function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}
