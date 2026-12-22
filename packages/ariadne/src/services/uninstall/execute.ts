import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import { planGitHookRemoval, uninstallGitHooks } from "../hooks/git";
import { removeAgentHooks, uninstallAgentHooks } from "../hooks/install";
import { hookAdapter } from "../hooks/registry";
import { parseJsonObject } from "../hooks/settings-file";
import { recordedKeys } from "../hooks/settings-keys";
import type { HookAdapter } from "../hooks/types";
import { hintOf } from "../install/apply";
import type { InstallAgent } from "../install/types";
import { diskView, type FileView, linkSafeView, overlayView } from "../integrations/file-view";
import {
  forgetManagedFile,
  managedState,
  type RemovableFile,
  removeManagedFile,
  removeManagedLink,
} from "../integrations/managed-file";
import type { Removed } from "../integrations/removal";
import { displayPath, type InstallScope, type ScopeBase } from "../integrations/scope";
import { legacyMcpFile, legacyMcpTarget } from "../legacy/mcp";
import {
  legacySkillFiles,
  legacySkillTarget,
  removeEmptyDirectories,
  SKILL_FILE,
  type SkillPlace,
  skillPlace,
} from "../legacy/skills";
import { entryAt } from "../paths";
import { stateDirectory } from "../store";
import { fileOf, type UninstallBases } from "./plan";
import type { UninstallAction, UninstallPlan, UninstallRow, UninstallTarget } from "./types";
import {
  canonicalOverlayView,
  manifestOutcome,
  removeUserHooks,
  removeUserSkill,
  surveyUser,
  type UserOutcome,
  type UserSurvey,
  userManifestDisplay,
  userTargetFile,
} from "./user";

export type UninstallMode = "preview" | "apply";

const RETRY_HINT = "Fix the cause, then run 'ari uninstall' again; it keeps what is already done";
const ORIGINAL_DETAIL = "as it was before the install, byte for byte";
const ENTRIES_DETAIL = "only ari's entries: the file changed after the install, so your edits stay";
const KEY_YOURS = "ari did not write this value, so it stays";
const KEY_CHANGED = "the value changed after the install, so it stays";
const DIRECTORY_KEPT = "the directory stays: it holds other files or is reached through a link";
const SKILL_BEHIND_LINK =
  "it is reached through a link into another agent's skills or out of the scope, so ari leaves it";
const NOTHING_REMOVED: Removed = { action: "unchanged", restored: null };

type SkillFile = { file: RemovableFile; place: SkillPlace; link: boolean; held: boolean };
type SkillSurvey = { files: readonly SkillFile[] } | { error: unknown };
type Context = {
  root: string | null;
  bases: UninstallBases;
  mode: UninstallMode;
  preview: FileView;
  skills: ReadonlyMap<UninstallTarget, SkillSurvey>;
  user: UserSurvey | null;
};
type HookRemoval = { adapter: HookAdapter; state: string; root: string; before: string | null; keys: string[] };

export async function executeUninstall(
  root: string | null,
  plan: UninstallPlan,
  bases: UninstallBases,
  mode: UninstallMode,
): Promise<UninstallRow[]> {
  const skills = new Map(
    plan.targets
      .filter((target) => target.kind === "skill" && target.skip === null)
      .map((target) => [target, surveySkills(bases, target)] as const),
  );
  const user = plan.scope === "user" ? surveyUser() : null;
  const preview = user === null ? overlayView() : canonicalOverlayView();
  const context: Context = { bases, mode, preview, root, skills, user };
  const rows: UninstallRow[] = [];
  const outcomes: { target: UninstallTarget; row: UninstallRow }[] = [];
  for (const target of plan.targets) {
    const done = await targetRows(context, target);
    rows.push(...done);
    for (const shown of done) outcomes.push({ row: shown, target });
  }
  const manifest = user === null ? [] : manifestRows(user, outcomes, mode, plan.clearsState);
  return mode === "apply" ? [...rows, ...forgetVanishedSkills(skills), ...manifest] : [...rows, ...manifest];
}

async function targetRows(context: Context, target: UninstallTarget): Promise<UninstallRow[]> {
  if (target.skip !== null) {
    const skipped = row(target, "skipped", { reason: target.skip });
    return [target.kind === "user-skill" ? { ...skipped, file: userTargetFile(target) } : skipped];
  }
  try {
    return await removeTarget(context, target);
  } catch (error) {
    return [failedRow(target, error)];
  }
}

function manifestRows(
  user: UserSurvey,
  outcomes: readonly { target: UninstallTarget; row: UninstallRow }[],
  mode: UninstallMode,
  clearsState: boolean,
): UninstallRow[] {
  const manifest = {
    agent: null,
    detail: null,
    hint: null,
    kind: "manifest" as const,
    reason: null,
    scope: "user" as const,
  };
  try {
    const outcome = manifestOutcome(user, outcomes, mode, clearsState);
    if (outcome === null) return [];
    return [{ ...manifest, action: outcome.action, detail: outcome.detail, file: outcome.file }];
  } catch (error) {
    return [
      {
        ...manifest,
        action: "failed",
        file: userManifestDisplay(),
        hint: hintOf(error, RETRY_HINT),
        reason: errorMessage(error),
      },
    ];
  }
}

function failedRow(target: UninstallTarget, error: unknown): UninstallRow {
  const failed = row(target, "failed", { hint: hintOf(error, RETRY_HINT), reason: errorMessage(error) });
  return { ...failed, file: targetFile(target) };
}

function forgetVanishedSkills(skills: ReadonlyMap<UninstallTarget, SkillSurvey>): UninstallRow[] {
  return [...skills].flatMap(([target, survey]) => {
    if ("error" in survey) return [];
    try {
      for (const skill of survey.files) {
        if (behindLink(skill) && !managedState(skill.file)) forgetManagedFile(skill.file);
      }
      return [];
    } catch (error) {
      return [failedRow(target, error)];
    }
  });
}

async function removeTarget(context: Context, target: UninstallTarget): Promise<UninstallRow[]> {
  if (target.kind === "git") return gitRows(context, target);
  if (target.kind === "user-skill") return [userSkillRow(context, target)];
  const agent = required(target.agent);
  const view = context.mode === "preview" ? context.preview : overlayView();
  if (target.scope === "user" && target.kind === "hooks") {
    return [userRow(target, removeUserHooks(agent, view, context.mode))];
  }
  if (target.kind === "hooks") return hookRows(context, target, agent, view);
  if (target.kind === "skill") return skillRows(context, target, agent, view);
  const files = legacyMcpFiles(agent, scopeOf(context.bases, target.scope));
  const removed = combineRemoved(files.map((file) => removeManagedFile(file, view, false)));
  if (context.mode === "apply") removeLegacy(files);
  return [fileRow(target, removed, filePath(target.kind, agent, target.scope))];
}

function userSkillRow(context: Context, target: UninstallTarget): UninstallRow {
  const view = context.mode === "preview" ? context.preview : overlayView();
  if (context.user === null || target.skill === undefined) throw new Error("ari's user skill needs the user scope");
  return userRow(target, removeUserSkill(target.skill, context.user, view, context.mode));
}

function userRow(target: UninstallTarget, outcome: UserOutcome): UninstallRow {
  if ("skipped" in outcome) return { ...row(target, "skipped", { reason: outcome.skipped }), file: outcome.file };
  return fileRow(target, outcome.removed, outcome.file);
}

function surveySkills(bases: UninstallBases, target: UninstallTarget): SkillSurvey {
  try {
    const agent = required(target.agent);
    const skills = legacySkillTarget(agent);
    const files = skills === undefined ? [] : legacySkillFiles(skills, scopeOf(bases, target.scope));
    return {
      files: files.map((file) => ({
        file,
        held: managedState(file),
        link: entryAt(join(file.base, file.file))?.isSymbolicLink() === true,
        place: skillPlace(file, agent),
      })),
    };
  } catch (error) {
    return { error };
  }
}

function skillRows(context: Context, target: UninstallTarget, agent: InstallAgent, view: FileView): UninstallRow[] {
  const survey = context.skills.get(target);
  if (survey === undefined) throw new Error(`The skills of ${agent} were not surveyed before the uninstall`);
  if ("error" in survey) throw survey.error;
  const rows = survey.files.flatMap((skill) => {
    if (behindLink(skill)) return [skippedSkill(target, skill.file)];
    const removed = removeSkill(skill, view, false);
    return removed.action === "unchanged" ? [] : [skillRow(target, removed, skill)];
  });
  if (context.mode === "apply") applySkills(survey.files);
  if (rows.length > 0) return rows;
  return [fileRow(target, NOTHING_REMOVED, filePath("skill", agent, target.scope))];
}

function applySkills(files: readonly SkillFile[]): void {
  for (const skill of files) {
    if (behindLink(skill)) continue;
    const removed = removeSkill(skill, linkSafeView, true);
    if (removed.action === "removed" && skill.place === "in-place") {
      removeEmptyDirectories(skill.file.base, dirname(skill.file.file));
    }
  }
}

function behindLink(skill: SkillFile): boolean {
  return skill.place === "foreign" && skill.held;
}

function removeSkill({ file, held, link }: SkillFile, view: FileView, forget: boolean): Removed {
  return link ? removeManagedLink(file, held, view, forget) : removeManagedFile(file, view, forget);
}

function skillRow(target: UninstallTarget, removed: Removed, skill: SkillFile): UninstallRow {
  const directory = dirname(skill.file.file);
  const gone =
    removed.action === "removed" && skill.place === "in-place" && !holdsOtherFiles(skill.file.base, directory);
  const shown = fileRow(target, removed, displayPath(target.scope, gone ? directory : skill.file.file));
  return gone || removed.action !== "removed" ? shown : { ...shown, detail: DIRECTORY_KEPT };
}

function skippedSkill(target: UninstallTarget, file: RemovableFile): UninstallRow {
  return {
    ...row(target, "skipped", { reason: SKILL_BEHIND_LINK }),
    file: displayPath(target.scope, dirname(file.file)),
  };
}

function holdsOtherFiles(base: string, directory: string): boolean {
  return readdirSync(join(base, directory)).some((name) => name !== SKILL_FILE);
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
  const removed = removeAgentHooks(root, adapter, state, view, false).hooks;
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

function legacyMcpFiles(agent: InstallAgent, base: ScopeBase): RemovableFile[] {
  const mcp = legacyMcpTarget(agent);
  const file = mcp === undefined ? null : legacyMcpFile(mcp, base);
  return file === null ? [] : [file];
}

function removeLegacy(files: readonly RemovableFile[]): void {
  for (const file of files) removeManagedFile(file, diskView, true);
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
  if (target.kind === "user-skill" || (target.scope === "user" && target.kind === "hooks")) {
    return userTargetFile(target);
  }
  return target.agent === null ? null : filePath(target.kind, target.agent, target.scope);
}

function filePath(kind: UninstallTarget["kind"], agent: InstallAgent, scope: InstallScope): string {
  if (kind === "git" || kind === "user-skill") return "";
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

function scopeOf(bases: UninstallBases, scope: InstallScope): ScopeBase {
  const base = bases[scope];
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
