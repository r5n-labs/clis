import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { type RoutingChoice, routingEdit } from "../agents/routing-setup";
import { AGENTS_FILE, agentsBlockText, configText, initialiseConfig, upsertAgentsBlock } from "../agents-md";
import { installGitHooks, planGitHooks } from "../hooks/git";
import { agentHooksText } from "../hooks/install";
import { hookAdapter, installHooks } from "../hooks/registry";
import { type InstallAction, plannedAction, settingsText, writeSettings } from "../hooks/settings-file";
import { displayPath, type InstallScope, type ScopeBase, scopeBase } from "../integrations/scope";
import { installMcp, mcpManagedFile, mcpTarget } from "../mcp/install";
import { combineActions, installSkills, requireWritten, skillManagedFile, skillTarget } from "../skills/install";
import { SKILLS } from "../skills/registry";
import { CONFIG_PATH, stateDirectory } from "../store";
import { undoCommand } from "./commands";
import { AGENTS_MD_TARGET, CONFIG_TARGET } from "./planner";
import type { InstallAgent, InstallPlan, PlannedTarget, TargetAction, TargetReport } from "./types";

export type ExecutionMode = "preview" | "apply";
export type ExecutionEvents = {
  start?(target: PlannedTarget): void;
  done?(target: PlannedTarget, rows: readonly TargetReport[]): void;
  failed?(target: PlannedTarget, row: TargetReport): void;
};
export type Execution = { rows: TargetReport[]; failed: boolean };

const INSTALLED_ACTIONS: ReadonlySet<TargetAction> = new Set(["created", "updated", "unchanged"]);
const RETRY_HINT = "Fix the cause, then run 'ari install' again; it keeps what is already done";

type FileView = {
  read(base: string, file: string): string | null;
  write(base: string, file: string, text: string): void;
};
type Scopes = Record<InstallScope, ScopeBase>;
type Context = { root: string; plan: InstallPlan; scopes: Scopes; view: FileView; mode: ExecutionMode };

export async function executePlan(
  root: string,
  plan: InstallPlan,
  mode: ExecutionMode,
  events: ExecutionEvents = {},
): Promise<Execution> {
  const context: Context = { mode, plan, root, scopes: await scopes(root), view: fileView(mode) };
  const rows: TargetReport[] = [];
  let failed = false;
  for (const target of plan.targets) {
    if (failed || target.skip !== null) {
      rows.push(report(target, failed ? "pending" : "skipped", failed ? null : target.skip));
      continue;
    }
    events.start?.(target);
    try {
      const done = await runTarget(context, target);
      rows.push(...done);
      events.done?.(target, done);
    } catch (error) {
      const row = { ...report(target, "failed", messageOf(error)), hint: hintOf(error) };
      rows.push(row);
      events.failed?.(target, row);
      failed = true;
    }
  }
  return { failed, rows };
}

async function runTarget(context: Context, target: PlannedTarget): Promise<TargetReport[]> {
  if (target.id === CONFIG_TARGET) return [fileRow(target, configFile(context))];
  if (target.id === AGENTS_MD_TARGET) return [fileRow(target, agentsBlock(context))];
  const { agent } = target;
  switch (target.kind) {
    case "hooks":
      return [fileRow(target, await agentHooks(context, required(agent)))];
    case "mcp":
      return [fileRow(target, mcpServer(context, required(agent), target.scope))];
    case "skill":
      return [fileRow(target, skills(context, required(agent), target.scope))];
    case "git":
      return gitHooks(context, target);
    case "routing":
      return routing(context, target);
    case "config":
      throw new Error(`ari has no configuration target "${target.id}"`);
  }
}

function configFile({ mode, plan, root, view }: Context): InstallAction {
  if (mode === "apply") return initialiseConfig(root, plan.pack);
  return previewWrite(view, root, CONFIG_PATH, (before) => configText(before, plan.pack));
}

function agentsBlock({ mode, root, view }: Context): InstallAction {
  if (mode === "apply") return upsertAgentsBlock(root).action;
  return previewWrite(view, root, AGENTS_FILE, agentsBlockText);
}

async function agentHooks({ mode, root, view }: Context, agent: InstallAgent): Promise<InstallAction> {
  const adapter = hookAdapter(agent);
  if (mode === "preview") return previewWrite(view, root, adapter.file, (before) => agentHooksText(adapter, before));
  const installed = await installHooks(root, agent);
  return "action" in installed ? installed.action : "unchanged";
}

function mcpServer({ mode, scopes, view }: Context, agent: InstallAgent, scope: InstallScope): InstallAction {
  const base = scopes[scope];
  if (mode === "apply") return installMcp(mcpTarget(agent), base).action;
  const file = mcpManagedFile(mcpTarget(agent), base);
  return previewWrite(view, file.base, file.file, (before) => file.install(before));
}

function skills({ mode, scopes, view }: Context, agent: InstallAgent, scope: InstallScope): InstallAction {
  const base = scopes[scope];
  const target = skillTarget(agent);
  if (mode === "apply") {
    const changes = installSkills(target, base);
    requireWritten(changes, agent);
    return combineActions(changes.flatMap((change) => (change.action === "refused" ? [] : [change.action])));
  }
  const planned = SKILLS.map((skill) => {
    const file = skillManagedFile(target, base, skill);
    return previewWrite(view, file.base, file.file, (before) => file.install(before));
  });
  return combineActions(planned);
}

async function gitHooks({ mode, root }: Context, target: PlannedTarget): Promise<TargetReport[]> {
  const files = mode === "apply" ? (await installGitHooks(root)).files : await planGitHooks(root);
  return files.map(({ action, path }) => ({ ...report(target, actionOf(action), null), file: path }));
}

function routing({ mode, plan, root, view }: Context, target: PlannedTarget): TargetReport[] {
  const choice: RoutingChoice | null = plan.routing;
  if (choice === null) return [];
  const before = mode === "apply" ? settingsText(root, CONFIG_PATH) : view.read(root, CONFIG_PATH);
  if (before === null) {
    throw new Exit(`${CONFIG_PATH} does not exist, so ari cannot set the routing`, "Run 'ari init' first");
  }
  const edit = routingEdit(before, choice);
  if (mode === "apply") writeSettings(root, CONFIG_PATH, edit.next);
  else view.write(root, CONFIG_PATH, edit.next);
  return edit.changes.map((change) => ({
    ...report(target, actionOf(change.action), null),
    agent: change.agent,
    detail: change.detail,
    key: change.key,
  }));
}

function previewWrite(
  view: FileView,
  base: string,
  file: string,
  edit: (before: string | null) => string,
): InstallAction {
  const before = view.read(base, file);
  const next = edit(before);
  view.write(base, file, next);
  return plannedAction(before, next);
}

function fileView(mode: ExecutionMode): FileView {
  const overlay = new Map<string, string>();
  return {
    read: (base, file) => overlay.get(join(base, file)) ?? settingsText(base, file),
    write: (base, file, text) => {
      if (mode === "preview") overlay.set(join(base, file), text);
    },
  };
}

async function scopes(root: string): Promise<Scopes> {
  return {
    project: { base: root, receipts: await stateDirectory(root), scope: "project" },
    user: await scopeBase("user", root),
  };
}

function fileRow(target: PlannedTarget, action: InstallAction): TargetReport {
  return report(target, actionOf(action), null);
}

function report(target: PlannedTarget, action: TargetAction, reason: string | null): TargetReport {
  const file = target.file === null ? null : target.file;
  return {
    action,
    agent: target.agent,
    detail: null,
    file: file === null ? null : displayFile(target.scope, file),
    hint: null,
    key: null,
    kind: target.kind,
    reason,
    scope: target.scope,
    undo: INSTALLED_ACTIONS.has(action) ? undoCommand(target) : null,
  };
}

function displayFile(scope: InstallScope, file: string): string {
  return scope === "user" && !file.startsWith("~/") ? displayPath(scope, file) : file;
}

function actionOf(action: InstallAction): TargetAction {
  return action === "removed" ? "updated" : action;
}

function required(agent: InstallAgent | null): InstallAgent {
  if (agent !== null) return agent;
  throw new Error("This target needs an agent");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hintOf(error: unknown): string {
  if (error instanceof Exit && error.hint !== undefined && error.hint.length > 0) return error.hint;
  return RETRY_HINT;
}
