import { Exit } from "@r5n/cli-core";
import { planGitHookRemoval, uninstallGitHooks } from "../hooks/git";
import { removeAgentHooks, uninstallAgentHooks } from "../hooks/install";
import { hookAdapter } from "../hooks/registry";
import type { InstallAgent } from "../install/types";
import { type FileView, overlayView } from "../integrations/file-view";
import { removeManagedFile } from "../integrations/managed-file";
import type { Removed } from "../integrations/removal";
import { displayPath, type InstallScope, type ScopeBase } from "../integrations/scope";
import { mcpManagedFile, mcpTarget, uninstallMcp } from "../mcp/install";
import { combineRemoved, skillManagedFile, skillTarget, uninstallSkills } from "../skills/install";
import { SKILLS } from "../skills/registry";
import { stateDirectory } from "../store";
import type { UninstallBases } from "./plan";
import type { UninstallAction, UninstallPlan, UninstallRow, UninstallTarget } from "./types";

export type UninstallMode = "preview" | "apply";

const RETRY_HINT = "Fix the cause, then run 'ari uninstall' again; it keeps what is already done";
const ORIGINAL_DETAIL = "as it was before the install, byte for byte";
const ENTRIES_DETAIL = "only ari's entries: the file changed after the install, so your edits stay";

type Context = { root: string | null; bases: UninstallBases; mode: UninstallMode; preview: FileView };

export async function executeUninstall(
  root: string | null,
  plan: UninstallPlan,
  bases: UninstallBases,
  mode: UninstallMode,
): Promise<UninstallRow[]> {
  const context: Context = { bases, mode, preview: overlayView(), root };
  const rows: UninstallRow[] = [];
  for (const target of plan.targets) {
    if (target.skip !== null) {
      rows.push(row(target, "skipped", { reason: target.skip }));
      continue;
    }
    try {
      rows.push(...(await removeTarget(context, target)));
    } catch (error) {
      const failed = row(target, "failed", { hint: hintOf(error), reason: messageOf(error) });
      rows.push({ ...failed, file: fileOf(target) });
    }
  }
  return rows;
}

async function removeTarget(context: Context, target: UninstallTarget): Promise<UninstallRow[]> {
  if (target.kind === "git") return gitRows(context, target);
  const agent = required(target.agent);
  const base = scopeOf(context, target.scope);
  const view = context.mode === "preview" ? context.preview : overlayView();
  const removed = await describe(context, target, agent, base, view);
  if (context.mode === "apply") await perform(context, target, agent, base);
  return [fileRow(target, removed, filePath(target.kind, agent, target.scope))];
}

async function describe(
  context: Context,
  target: UninstallTarget,
  agent: InstallAgent,
  base: ScopeBase,
  view: FileView,
): Promise<Removed> {
  if (target.kind === "hooks") {
    const root = requiredRoot(context);
    return removeAgentHooks(root, hookAdapter(agent), { forget: false, state: await stateDirectory(root), view });
  }
  if (target.kind === "mcp") return removeManagedFile(mcpManagedFile(mcpTarget(agent), base), view, false);
  const skills = skillTarget(agent);
  return combineRemoved(SKILLS.map((skill) => removeManagedFile(skillManagedFile(skills, base, skill), view, false)));
}

async function perform(context: Context, target: UninstallTarget, agent: InstallAgent, base: ScopeBase): Promise<void> {
  if (target.kind === "hooks") {
    const root = requiredRoot(context);
    uninstallAgentHooks(root, hookAdapter(agent), await stateDirectory(root));
    return;
  }
  if (target.kind === "mcp") uninstallMcp(mcpTarget(agent), base);
  else uninstallSkills(skillTarget(agent), base);
}

async function gitRows(context: Context, target: UninstallTarget): Promise<UninstallRow[]> {
  const root = requiredRoot(context);
  const files = await planGitHookRemoval(root);
  if (context.mode === "apply") await uninstallGitHooks(root);
  return files.map(({ action, path }) => ({
    ...row(target, action === "removed" ? "removed" : "unchanged", {}),
    file: path,
  }));
}

function fileOf(target: UninstallTarget): string | null {
  return target.agent === null ? null : filePath(target.kind, target.agent, target.scope);
}

function filePath(kind: UninstallTarget["kind"], agent: InstallAgent, scope: InstallScope): string {
  if (kind === "hooks") return hookAdapter(agent).file;
  const file = kind === "mcp" ? mcpTarget(agent)[scope] : skillTarget(agent)[scope];
  return displayPath(scope, file ?? "");
}

function fileRow(target: UninstallTarget, removed: Removed, file: string): UninstallRow {
  const action = actionOf(removed);
  const detail = removed.restored === null ? null : removed.restored === "original" ? ORIGINAL_DETAIL : ENTRIES_DETAIL;
  return { ...row(target, action, { detail }), file };
}

function actionOf({ action }: Removed): UninstallAction {
  return action === "removed" ? "removed" : action === "unchanged" ? "unchanged" : "restored";
}

function row(
  target: UninstallTarget,
  action: UninstallAction,
  fields: { detail?: string | null; reason?: string | null; hint?: string | null },
): UninstallRow {
  return {
    action,
    agent: target.agent,
    detail: fields.detail ?? null,
    file: null,
    hint: fields.hint ?? null,
    kind: target.kind,
    reason: fields.reason ?? null,
    scope: target.scope,
  };
}

function scopeOf(context: Context, scope: InstallScope): ScopeBase {
  const base = context.bases[scope];
  if (base !== undefined) return base;
  throw new Error(`The ${scope} scope is not part of this uninstall`);
}

function requiredRoot({ root }: Context): string {
  if (root !== null) return root;
  throw new Error("This uninstall target needs a repository");
}

function required(agent: InstallAgent | null): InstallAgent {
  if (agent !== null) return agent;
  throw new Error("This uninstall target needs an agent");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function hintOf(error: unknown): string {
  return error instanceof Exit && error.hint !== undefined && error.hint.length > 0 ? error.hint : RETRY_HINT;
}
