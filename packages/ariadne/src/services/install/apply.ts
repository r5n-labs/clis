import { Exit, errorMessage } from "@r5n/cli-core";
import { type RoutingChoice, routingEdit } from "../agents/routing-setup";
import { AGENTS_FILE, agentsBlockText, configText, initialiseConfig, upsertAgentsBlock } from "../agents-md";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { installGitHooks, planGitHooks } from "../hooks/git";
import { installAgentHooks, planHookFile } from "../hooks/install";
import { hookAdapter } from "../hooks/registry";
import { type InstallAction, plannedAction, settingsText, writeSettings } from "../hooks/settings-file";
import type { KeyChange } from "../hooks/settings-keys";
import { type FileView, overlayView } from "../integrations/file-view";
import { CONFIG_PATH, stateDirectory } from "../store";
import { undoCommand } from "./commands";
import { AGENTS_MD_TARGET, CONFIG_TARGET, INSTALLED_ACTIONS } from "./planner";
import { signingEdit } from "./signing";
import type { InstallAgent, InstallPlan, PlannedTarget, TargetAction, TargetReport } from "./types";

export type ExecutionMode = "preview" | "apply";
export type ExecutionEvents = {
  start?(target: PlannedTarget): void;
  done?(target: PlannedTarget, rows: readonly TargetReport[]): void;
  failed?(target: PlannedTarget, row: TargetReport): void;
};
export type Execution = { rows: TargetReport[]; failed: boolean };

const RETRY_HINT = "Fix the cause, then run 'ari install' again; it keeps what is already done";
const MEMORY_KIND = "memory";

type Context = { root: string; plan: InstallPlan; view: FileView; mode: ExecutionMode };
type HookRows = { action: InstallAction; settings: readonly KeyChange[] };

export async function executePlan(
  root: string,
  plan: InstallPlan,
  mode: ExecutionMode,
  events: ExecutionEvents = {},
): Promise<Execution> {
  const context: Context = { mode, plan, root, view: overlayView() };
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
      const row = { ...report(target, "failed", errorMessage(error)), hint: hintOf(error, RETRY_HINT) };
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
      return hookRows(target, await agentHooks(context, required(agent)));
    case "git":
      return gitHooks(context, target);
    case "routing":
      return routing(context, target);
    case "signing":
      return signing(context, target);
    case "config":
    case "memory":
      throw new Error(`ari has no ${target.kind} target "${target.id}"`);
  }
}

function configFile({ mode, plan, root, view }: Context): InstallAction {
  const runSetup = plan.runSetup ?? null;
  if (mode === "apply") return initialiseConfig(root, plan.pack, runSetup);
  return previewWrite(view, root, CONFIG_PATH, (before) => configText(before, plan.pack, runSetup));
}

function agentsBlock({ mode, root, view }: Context): InstallAction {
  if (mode === "apply") return upsertAgentsBlock(root).action;
  return previewWrite(view, root, AGENTS_FILE, agentsBlockText);
}

async function agentHooks({ mode, root, view }: Context, agent: InstallAgent): Promise<HookRows> {
  const adapter = hookAdapter(agent);
  if (mode === "apply") return installAgentHooks(root, adapter, await stateDirectory(root));
  const plan = planHookFile(adapter, view.read(root, adapter.file));
  view.write(root, adapter.file, plan.next);
  return { action: plan.hooks, settings: plan.settings };
}

function hookRows(target: PlannedTarget, { action, settings }: HookRows): TargetReport[] {
  const memory = settings.map((change) => ({
    ...report({ ...target, kind: MEMORY_KIND }, change.action, keyReason(target, change)),
    key: change.key,
    undo: null,
  }));
  return [fileRow(target, action), ...memory];
}

function keyReason(target: PlannedTarget, change: KeyChange): string | null {
  if (change.action !== "skipped") return null;
  return `${target.file ?? ""} sets ${change.key} itself; ari leaves a value you set`;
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
    throw new Exit(`${CONFIG_PATH} does not exist, so ari cannot set the routing`, "Run 'ari install' first");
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

function signing({ mode, plan, root, view }: Context, target: PlannedTarget): TargetReport[] {
  if (plan.signing === undefined) return [];
  const read = (file: string): string | null => (mode === "apply" ? settingsText(root, file) : view.read(root, file));
  const edit = signingEdit(plan.signing, read(CONFIG_PATH), read(ALLOWED_SIGNERS_PATH));
  for (const { file, next } of edit.writes) {
    if (mode === "apply") writeSettings(root, file, next);
    else view.write(root, file, next);
  }
  return edit.changes.map((change) => ({
    ...report(target, actionOf(change.action), null),
    detail: change.detail,
    file: change.file,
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

function fileRow(target: PlannedTarget, action: InstallAction): TargetReport {
  return report(target, actionOf(action), null);
}

function report(target: PlannedTarget, action: TargetAction, reason: string | null): TargetReport {
  return {
    action,
    agent: target.agent,
    detail: null,
    file: target.file,
    hint: null,
    key: null,
    kind: target.kind,
    reason,
    scope: target.scope,
    undo: INSTALLED_ACTIONS.has(action) ? undoCommand(target) : null,
  };
}

function actionOf(action: InstallAction): TargetAction {
  return action === "removed" ? "updated" : action;
}

function required(agent: InstallAgent | null): InstallAgent {
  if (agent !== null) return agent;
  throw new Error("This target needs an agent");
}

export function hintOf(error: unknown, retry: string): string {
  if (error instanceof Exit && error.hint !== undefined && error.hint.length > 0) return error.hint;
  return retry;
}
