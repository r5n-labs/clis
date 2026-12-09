import { dirname } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import { planGitHookRemoval, uninstallGitHooks } from "../hooks/git";
import { agentHooksFile, uninstallAgentHooks } from "../hooks/install";
import { hookAdapter } from "../hooks/registry";
import { parseJsonObject } from "../hooks/settings-file";
import { recordedKeys } from "../hooks/settings-keys";
import type { HookAdapter } from "../hooks/types";
import { hintOf } from "../install/apply";
import type { InstallAgent } from "../install/types";
import { diskView, type FileView, overlayView } from "../integrations/file-view";
import { type RemovableFile, removeManagedFile } from "../integrations/managed-file";
import type { Removed } from "../integrations/removal";
import { displayPath, type InstallScope, type ScopeBase } from "../integrations/scope";
import { legacyMcpFile, legacyMcpTarget } from "../legacy/mcp";
import { legacySkillFiles, legacySkillTarget, removeEmptyDirectories } from "../legacy/skills";
import { stateDirectory } from "../store";
import { fileOf, type UninstallBases } from "./plan";
import type { UninstallAction, UninstallPlan, UninstallRow, UninstallTarget } from "./types";

export type UninstallMode = "preview" | "apply";

const RETRY_HINT = "Fix the cause, then run 'ari uninstall' again; it keeps what is already done";
const ORIGINAL_DETAIL = "as it was before the install, byte for byte";
const ENTRIES_DETAIL = "only ari's entries: the file changed after the install, so your edits stay";
const KEY_YOURS = "ari did not write this value, so it stays";
const KEY_CHANGED = "the value changed after the install, so it stays";

type Context = { root: string | null; bases: UninstallBases; mode: UninstallMode; preview: FileView };
type HookRemoval = { adapter: HookAdapter; state: string; root: string; before: string | null; keys: string[] };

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
      const failed = row(target, "failed", { hint: hintOf(error, RETRY_HINT), reason: errorMessage(error) });
      rows.push({ ...failed, file: targetFile(target) });
    }
  }
  return rows;
}

async function removeTarget(context: Context, target: UninstallTarget): Promise<UninstallRow[]> {
  if (target.kind === "git") return gitRows(context, target);
  const agent = required(target.agent);
  const view = context.mode === "preview" ? context.preview : overlayView();
  if (target.kind === "hooks") return hookRows(context, target, agent, view);
  const files = legacyFiles(target, agent, scopeOf(context, target.scope));
  const removed = combineRemoved(files.map((file) => removeManagedFile(file, view, false)));
  if (context.mode === "apply") removeLegacy(target, files);
  return [fileRow(target, removed, filePath(target.kind, agent, target.scope))];
}

async function hookRows(
  context: Context,
  target: UninstallTarget,
  agent: InstallAgent,
  view: FileView,
): Promise<UninstallRow[]> {
  const root = requiredRoot(context);
  const adapter = hookAdapter(agent);
  const state = await stateDirectory(root);
  const before = view.read(root, adapter.file);
  const keys = Object.keys(adapter.defaults ?? {});
  const removed = removeManagedFile(agentHooksFile(root, adapter, state), view, false);
  const removal: HookRemoval = { adapter, before, keys, root, state };
  const memory = memoryRows(target, removal, view.read(root, adapter.file));
  if (context.mode === "apply") uninstallAgentHooks(root, adapter, state);
  return [fileRow(target, removed, adapter.file), ...memory];
}

function memoryRows(target: UninstallTarget, removal: HookRemoval, after: string | null): UninstallRow[] {
  const { adapter, before, keys, state } = removal;
  const recorded = recordedKeys(state, adapter.file);
  const had = keysIn(adapter.file, before);
  const kept = keysIn(adapter.file, after);
  return keys.flatMap((key) => {
    if (!had.has(key) && !Object.hasOwn(recorded, key)) return [];
    const base = { ...row(target, "removed", {}), file: adapter.file, kind: "memory" as const };
    if (!kept.has(key)) return [{ ...base, detail: key }];
    const reason = Object.hasOwn(recorded, key) ? KEY_CHANGED : KEY_YOURS;
    return [{ ...base, action: "unchanged" as const, detail: key, reason }];
  });
}

function keysIn(file: string, text: string | null): Set<string> {
  if (text === null) return new Set();
  try {
    return new Set(Object.keys(parseJsonObject(file, text)));
  } catch {
    return new Set();
  }
}

function legacyFiles(target: UninstallTarget, agent: InstallAgent, base: ScopeBase): RemovableFile[] {
  if (target.kind === "mcp") {
    const mcp = legacyMcpTarget(agent);
    const file = mcp === undefined ? null : legacyMcpFile(mcp, base);
    return file === null ? [] : [file];
  }
  const skills = legacySkillTarget(agent);
  return skills === undefined ? [] : legacySkillFiles(skills, base);
}

function removeLegacy(target: UninstallTarget, files: readonly RemovableFile[]): void {
  for (const file of files) {
    const removed = removeManagedFile(file, diskView, true);
    if (target.kind === "skill" && removed.action === "removed") removeEmptyDirectories(file.base, dirname(file.file));
  }
}

function combineRemoved(parts: readonly Removed[]): Removed {
  const changed = parts.filter((part) => part.action !== "unchanged");
  if (changed.length === 0) return { action: "unchanged", restored: null };
  const restored = changed.map((part) => part.restored);
  return {
    action: changed.every((part) => part.action === "removed") ? "removed" : "updated",
    restored: restored.find((how) => how === "original") ?? restored.find((how) => how !== null) ?? null,
  };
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

function targetFile(target: UninstallTarget): string | null {
  return target.agent === null ? null : filePath(target.kind, target.agent, target.scope);
}

function filePath(kind: UninstallTarget["kind"], agent: InstallAgent, scope: InstallScope): string {
  if (kind === "git") return "";
  const file = fileOf(kind, agent, scope);
  return kind === "hooks" ? (file ?? "") : displayPath(scope, file ?? "");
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
