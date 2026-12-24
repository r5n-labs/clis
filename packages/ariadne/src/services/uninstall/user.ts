import { existsSync, readdirSync, rmdirSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { withFileLock } from "@r5n/cli-core";
import { type InstallReceipt, readReceipt } from "../hooks/install-receipt";
import { canonicalPath } from "../hooks/projects";
import { settingsText } from "../hooks/settings-file";
import {
  USER_AGENTS,
  USER_RECEIPTS_STORE,
  type UserAgent,
  userHookPath,
  userHooksFile,
  userHooksInText,
} from "../hooks/user-hooks";
import { INSTALL_AGENT_NAMES } from "../install/planner";
import type { InstallAgent } from "../install/types";
import { removeEmptyCreated, takeCreatedDirectories } from "../install/user-directories";
import {
  readUserManifest,
  removeUserManifest,
  rewriteUserManifest,
  type UserManifest,
  userManifestPath,
} from "../install/user-manifest";
import {
  isUserSkill,
  USER_SKILL_READERS,
  USER_SKILL_TEXT,
  USER_SKILLS,
  type UserSkill,
  userSkillFile,
  userSkillPath,
} from "../install/user-skill";
import { diskView, type FileView, linkSafeView } from "../integrations/file-view";
import {
  forgetManagedFile,
  type ManagedFile,
  managedState,
  removeManagedFile,
  removeManagedLink,
} from "../integrations/managed-file";
import type { Removed } from "../integrations/removal";
import { userHome, userReceipts } from "../integrations/user-paths";
import { entryAt } from "../paths";
import type { UninstallMode } from "./execute";
import type { UninstallRow, UninstallSelection, UninstallTarget } from "./types";
import { clearUserState, type UserStateParts, userStateDetail, userStateParts } from "./user-state";

export type AgentHeld = "held" | "unreadable" | "none";
export type SurveyedAgent = { held: AgentHeld; receipt: boolean };
export type SurveyedSkill = {
  file: string;
  exists: boolean;
  link: boolean;
  held: boolean;
  text: string | null;
  error: unknown;
  receipt: InstallReceipt | null;
  real: string;
};
export type UserSurvey = {
  agents: Readonly<Record<UserAgent, SurveyedAgent>>;
  skills: Readonly<Record<UserSkill, SurveyedSkill>>;
  manifest: UserManifest | null;
};
export type UserOutcome = { file: string; removed: Removed } | { file: string; skipped: string };
export type ManifestOutcome = { file: string; action: "removed" | "restored"; detail: string | null };

const HOME_PREFIX = "~";
const LOCK_NAME = "install";
const REMOVAL_ORDER: readonly InstallAgent[] = [...INSTALL_AGENT_NAMES].reverse();
const CLAUDE_PLACE: UserSkill = "claude";
const AGENTS_PLACE: UserSkill = "agents";
const SKILL_YOURS = "it no longer holds ari's marker, so it is yours now and stays";
const SKILL_EDITED = "it changed after ari wrote it, so it stays; delete it yourself";
const MANIFEST_LISTS = "it now lists only what is still installed";
const NOTHING: Removed = { action: "unchanged", restored: null };
const NO_MANIFEST: Pick<UserManifest, "agents" | "skills"> = { agents: [], skills: [] };

export function surveyUser(): UserSurvey {
  const agents = Object.fromEntries(USER_AGENTS.map((agent) => [agent, surveyAgent(agent)])) as Record<
    UserAgent,
    SurveyedAgent
  >;
  const skills = Object.fromEntries(USER_SKILLS.map((skill) => [skill, surveySkill(skill)])) as Record<
    UserSkill,
    SurveyedSkill
  >;
  return { agents, manifest: readUserManifest(), skills };
}

export function userHookTargets(selection: UninstallSelection): UninstallTarget[] {
  const named = selection.agents !== undefined && selection.kinds?.has("hooks") === true;
  return REMOVAL_ORDER.filter((agent) => selection.agents?.includes(agent) ?? true).flatMap((agent) => {
    const present = attempt(() => leftBehind(userHooksFile(agent)), true);
    return present || named ? [{ agent, kind: "hooks" as const, scope: "user" as const, skip: null }] : [];
  });
}

export function userSkillTargets(selection: UninstallSelection): UninstallTarget[] {
  const places = USER_SKILLS.filter(
    (skill) => selection.agents?.some((agent) => USER_SKILL_READERS[skill].includes(agent)) ?? true,
  ).filter((skill) => attempt(() => leftBehind(userSkillFile(skill)), true));
  const shared = places.includes(CLAUDE_PLACE) && userSkillPath(CLAUDE_PLACE) === userSkillPath(AGENTS_PLACE);
  return places.map((skill) => ({
    agent: null,
    kind: "user-skill" as const,
    scope: "user" as const,
    skill,
    skip:
      shared && skill === AGENTS_PLACE
        ? `${homeDisplay(userSkillPath(skill))} is the Claude Code skill's file through a linked skills directory, and the row of that skill removes it`
        : null,
  }));
}

export function removeUserHooks(agent: UserAgent, view: FileView, mode: UninstallMode): UserOutcome {
  const managed = userHooksFile(agent);
  const removed = removeManagedFile(managed, view, false);
  if (mode === "apply") underLock(() => removeManagedFile(managed, diskView, true));
  return { file: homeDisplay(managed.file), removed };
}

export function removeUserSkill(
  skill: UserSkill,
  survey: UserSurvey,
  view: FileView,
  mode: UninstallMode,
): UserOutcome {
  const place = survey.skills[skill];
  const managed = userSkillFile(skill);
  const file = homeDisplay(place.file);
  const apply = <T>(outcome: T, run: () => Removed): T => {
    if (mode === "apply") underLock(() => afterRemoval(run(), place.file));
    return outcome;
  };
  if (place.error !== null) throw place.error;
  if (place.link) {
    const removed = removeManagedLink(managed, place.held, view, false);
    return apply({ file, removed }, () => removeManagedLink(managed, place.held, linkSafeView, true));
  }
  if (!place.exists || !place.held) {
    return apply(place.exists ? { file, skipped: SKILL_YOURS } : { file, removed: NOTHING }, () => {
      forgetManagedFile(managed);
      return NOTHING;
    });
  }
  if (place.text !== USER_SKILL_TEXT && place.text !== place.receipt?.installed) return { file, skipped: SKILL_EDITED };
  const removed = removeManagedFile(managed, view, false);
  return apply({ file, removed }, () => removeManagedFile(managed, linkSafeView, true));
}

export function manifestOutcome(
  survey: UserSurvey,
  outcomes: readonly { target: UninstallTarget; row: UninstallRow }[],
  mode: UninstallMode,
  clearsState: boolean,
): ManifestOutcome | null {
  if (survey.manifest === null && !clearsState) return null;
  const manifest = survey.manifest ?? NO_MANIFEST;
  const rowOf = (kind: UninstallTarget["kind"], match: (target: UninstallTarget) => boolean): UninstallRow | null =>
    outcomes.find(({ target }) => target.kind === kind && target.scope === "user" && match(target))?.row ?? null;
  const agents = USER_AGENTS.filter((agent) => {
    const row = rowOf("hooks", (target) => target.agent === agent);
    const state = survey.agents[agent];
    const ours = state.held === "held" || manifest.agents.includes(agent) || state.receipt;
    if (row !== null) return row.action === "failed" && ours;
    return state.held === "held" || (state.held === "unreadable" && ours);
  });
  const deleted = new Set(
    USER_SKILLS.filter((skill) => {
      const row = rowOf("user-skill", (target) => target.skill === skill);
      return row?.action === "removed" && !survey.skills[skill].link;
    }).map((skill) => survey.skills[skill].real),
  );
  const skills = USER_SKILLS.filter((skill) => {
    const place = survey.skills[skill];
    const row = rowOf("user-skill", (target) => target.skill === skill);
    if (row?.action === "failed") return place.held || manifest.skills.includes(skill) || place.receipt !== null;
    if (row !== null && row.action !== "skipped") return false;
    return place.held && !deleted.has(place.real);
  });
  const file = userManifestDisplay();
  if (agents.length === 0 && skills.length === 0) {
    const state = userStateParts();
    const detail = userStateDetail(state);
    if (mode === "apply") clearUserInstall(state);
    return survey.manifest === null && detail === null ? null : { action: "removed", detail, file };
  }
  const listed = survey.manifest;
  if (listed === null) return null;
  if (sameMembers(agents, manifest.agents) && sameMembers(skills, manifest.skills)) return null;
  if (mode === "apply") underLock(() => rewriteUserManifest({ ...listed, agents, skills }));
  return { action: "restored", detail: MANIFEST_LISTS, file };
}

export function canonicalOverlayView(): FileView {
  const overlay = new Map<string, string | null>();
  const key = (base: string, file: string): string => {
    const path = join(base, file);
    return join(canonicalPath(dirname(path)), basename(path));
  };
  return {
    read: (base, file) => {
      const path = key(base, file);
      return overlay.has(path) ? (overlay.get(path) ?? null) : settingsText(base, file);
    },
    remove: (base, file) => {
      overlay.set(key(base, file), null);
    },
    write: (base, file, text) => {
      overlay.set(key(base, file), text);
    },
  };
}

export function userManifestDisplay(): string {
  return homeDisplay(userManifestPath());
}

export function homeDisplay(file: string): string {
  const home = canonicalPath(userHome());
  const inside = relative(home, join(canonicalPath(dirname(file)), basename(file)));
  return inside.length > 0 && !inside.startsWith("..") && !inside.startsWith(sep)
    ? `${HOME_PREFIX}${sep}${inside}`
    : file;
}

export function userTargetFile(target: UninstallTarget): string {
  if (target.kind === "user-skill") return homeDisplay(userSkillPath(target.skill ?? CLAUDE_PLACE));
  return target.agent === null ? "" : homeDisplay(userHookPath(target.agent));
}

function surveyAgent(agent: UserAgent): SurveyedAgent {
  const file = userHookPath(agent);
  const receipt = attempt(() => readReceipt(userReceipts(), file, USER_RECEIPTS_STORE) !== null, false);
  try {
    return { held: userHooksInText(agent, settingsText("/", file)) ? "held" : "none", receipt };
  } catch {
    return { held: "unreadable", receipt };
  }
}

function surveySkill(skill: UserSkill): SurveyedSkill {
  const managed = userSkillFile(skill);
  const entry = entryAt(managed.file);
  const read = readSkill(managed.file);
  const text = "text" in read ? read.text : null;
  return {
    error: "error" in read ? read.error : null,
    exists: entry !== null,
    file: managed.file,
    held: isUserSkill(text),
    link: entry?.isSymbolicLink() === true,
    real: canonicalPath(managed.file),
    receipt: attempt(() => readReceipt(managed.receipts.directory, managed.file, managed.receipts.store), null),
    text,
  };
}

function readSkill(file: string): { text: string | null } | { error: unknown } {
  try {
    return { text: settingsText("/", file) };
  } catch (error) {
    return { error };
  }
}

function leftBehind(file: ManagedFile): boolean {
  return managedState(file) || readReceipt(file.receipts.directory, file.file, file.receipts.store) !== null;
}

function afterRemoval(removed: Removed, file: string): void {
  if (removed.action !== "removed") return;
  const directory = dirname(file);
  if (existsSync(directory) && readdirSync(directory).length === 0) rmdirSync(directory);
}

function clearUserInstall(state: UserStateParts): void {
  let created: string[] = [];
  underLock(() => {
    clearUserState(state);
    removeUserManifest();
    created = takeCreatedDirectories();
  });
  removeEmptyCreated(created);
}

function underLock(run: () => void): void {
  const receipts = userReceipts();
  if (!existsSync(receipts)) {
    run();
    return;
  }
  withFileLock(join(receipts, LOCK_NAME), run);
}

function sameMembers<T>(left: readonly T[], right: readonly T[]): boolean {
  return left.length === right.length && left.every((item) => right.includes(item));
}

function attempt<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch {
    return fallback;
  }
}
