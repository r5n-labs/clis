import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { errorMessage, UsageError, withFileLock } from "@r5n/cli-core";
import { diffLines } from "../../domain/line-diff";
import { canonicalPath } from "../hooks/projects";
import { hookAdapter } from "../hooks/registry";
import { type InstallAction, plannedAction, settingsText } from "../hooks/settings-file";
import { USER_AGENTS, type UserAgent, userHookPath, userHooksFile, userHooksInText } from "../hooks/user-hooks";
import { overlayView } from "../integrations/file-view";
import { installManagedFile, type ManagedFile } from "../integrations/managed-file";
import { claudeHome, type UserEnvironment, userHome, userReceipts } from "../integrations/user-paths";
import { CONFIG_PATH } from "../store";
import { hintOf } from "./apply";
import { CHANGED_ACTIONS, INSTALLED_ACTIONS } from "./planner";
import { checkAriOnPath } from "./self-check";
import { AGENT_BINARIES } from "./state";
import type { InstallCheck, TargetAction } from "./types";
import { missingDirectories, recordCreatedDirectories } from "./user-directories";
import {
  isUserSkill,
  USER_SKILL_LABELS,
  USER_SKILL_READERS,
  USER_SKILL_TEXT,
  USER_SKILLS,
  type UserSkill,
  userSkillFile,
} from "./user-skill";

export type UserTargetKind = "hooks" | "skill";
export type UserTarget = {
  id: string;
  kind: UserTargetKind;
  agent: UserAgent | null;
  skill: UserSkill | null;
  file: string;
  managed: ManagedFile;
  skip: string | null;
};
export type UserWarning = { code: "hooks-twice" | "home-repository"; message: string; fix: string };
export type UserPlan = { agents: UserAgent[]; hooksOnly: boolean; targets: UserTarget[]; warnings: UserWarning[] };
export type UserRow = {
  id: string;
  kind: UserTargetKind;
  agent: UserAgent | null;
  skill: UserSkill | null;
  file: string;
  link: string | null;
  action: TargetAction;
  reason: string | null;
  hint: string | null;
  undo: string | null;
};
export type UserFile = { file: string; text: string; diff: string[] };
export type UserExecution = { rows: UserRow[]; files: UserFile[]; failed: boolean };
export type UserInstallation = { agents: UserAgent[]; skills: UserSkill[] };
export type UserPlanOptions = { agents: readonly UserAgent[] | undefined; hooksOnly: boolean };

export const USER_INSTALL_COMMAND = "ari install --scope user";
export const USER_UNINSTALL_COMMAND = "ari uninstall --scope user";

const LOCK_NAME = "install";
const PLAN_CHECK = "user install plan";
const RETRY_HINT = "Fix the cause, then run 'ari install --scope user' again; it keeps what is already done";
const CLAUDE: UserAgent = "claude";
const CURSOR: UserAgent = "cursor";
const CLAUDE_SETTINGS = "settings.json";
const GIT_DIRECTORY = ".git";

export function planUserInstall(options: UserPlanOptions, env: UserEnvironment = process.env): UserPlan {
  const explicit = options.agents !== undefined;
  const chosen = options.agents ?? USER_AGENTS.filter((agent) => onPath(agent, env) || installedFor(agent, env));
  const twice = chosen.includes(CURSOR) && (chosen.includes(CLAUDE) || installedFor(CLAUDE, env));
  const agents = USER_AGENTS.filter((agent) => chosen.includes(agent) && !(twice && !explicit && agent === CURSOR));
  if (agents.length === 0) {
    throw new UsageError(
      "No agent was found on PATH for a user install",
      `Name the agents with --agent, for example '${USER_INSTALL_COMMAND} --agent claude --dry-run'`,
    );
  }
  const warnings = [...(twice ? [hooksTwice(explicit, env)] : []), ...homeRepository(env)];
  const hooks = agents.map((agent) => hooksTarget(agent, env));
  const skills = options.hooksOnly
    ? []
    : USER_SKILLS.filter((skill) => USER_SKILL_READERS[skill].some((reader) => agents.includes(reader)));
  return { agents, hooksOnly: options.hooksOnly, targets: [...hooks, ...skillTargets(skills, env)], warnings };
}

export function executeUserInstall(
  plan: UserPlan,
  mode: "preview" | "apply",
  env: UserEnvironment = process.env,
): UserExecution {
  const view = overlayView();
  const rows: UserRow[] = [];
  const files: UserFile[] = [];
  const write = (target: UserTarget): TargetAction => {
    if (mode === "apply") return actionOf(installManagedFile(target.managed));
    const before = view.read("/", target.file);
    const next = target.managed.install(before);
    view.write("/", target.file, next);
    const action = plannedAction(before, next);
    if (action !== "unchanged") files.push({ diff: diffLines(before ?? "", next), file: target.file, text: next });
    return actionOf(action);
  };
  const run = (): boolean => {
    let failed = false;
    for (const target of plan.targets) {
      if (failed || target.skip !== null) {
        rows.push(row(plan, target, failed ? "pending" : "skipped", failed ? null : target.skip, null));
        continue;
      }
      try {
        rows.push(row(plan, target, write(target), null, null));
      } catch (error) {
        rows.push(row(plan, target, "failed", errorMessage(error), hintOf(error, RETRY_HINT)));
        failed = true;
      }
    }
    return failed;
  };
  if (mode === "preview") return { failed: run(), files, rows };
  const receipts = userReceipts(env);
  const created = missingDirectories(
    plan.targets.filter((target) => target.skip === null).map((target) => target.file),
    env,
  );
  mkdirSync(receipts, { recursive: true });
  const locked = (): boolean => {
    recordCreatedDirectories(created, env);
    return run();
  };
  return { failed: withFileLock(join(receipts, LOCK_NAME), locked), files, rows };
}

export function userSelfCheck(rows: readonly UserRow[]): InstallCheck[] {
  const installed = rows.filter((candidate) => INSTALLED_ACTIONS.has(candidate.action));
  const files = installed.map(checkRow);
  return installed.some((candidate) => candidate.kind === "hooks")
    ? [checkAriOnPath(Bun.which("ari")), ...files]
    : files;
}

export function userPlanDrift(
  plan: UserPlan,
  rows: readonly UserRow[],
  others: readonly string[] = [],
): InstallCheck | null {
  const changing = [
    ...rows.filter((candidate) => CHANGED_ACTIONS.has(candidate.action)).map((candidate) => candidate.file),
    ...others,
  ];
  if (changing.length === 0) return null;
  return {
    detail: `${changing.length} file(s) would change: ${changing.join(", ")}`,
    hint: userInstallCommand(plan),
    name: PLAN_CHECK,
    ok: false,
  };
}

export function userInstallCommand(plan: Pick<UserPlan, "agents" | "hooksOnly">): string {
  const hooks = plan.hooksOnly ? " --hooks" : "";
  return `${USER_INSTALL_COMMAND} --agent ${plan.agents.join(",")}${hooks} --yes`;
}

export function userInstallation(env: UserEnvironment = process.env): UserInstallation {
  return {
    agents: USER_AGENTS.filter((agent) => installedFor(agent, env)),
    skills: USER_SKILLS.filter((skill) => readable(userSkillFile(skill, env).file) === USER_SKILL_TEXT),
  };
}

export function agentLabel(agent: UserAgent): string {
  return hookAdapter(agent).label;
}

export function rowName(target: Pick<UserRow, "agent" | "kind" | "skill">): string {
  if (target.kind === "skill") return `skill for ${USER_SKILL_LABELS[target.skill ?? "claude"]}`;
  return `${agentLabel(target.agent ?? CLAUDE)} hooks`;
}

function hooksTarget(agent: UserAgent, env: UserEnvironment): UserTarget {
  const managed = userHooksFile(agent, env);
  return { agent, file: managed.file, id: `hooks:${agent}`, kind: "hooks", managed, skill: null, skip: null };
}

function skillTargets(skills: readonly UserSkill[], env: UserEnvironment): UserTarget[] {
  const targets: UserTarget[] = [];
  for (const skill of skills) {
    const managed = userSkillFile(skill, env);
    const same = targets.find((other) => canonicalPath(other.file) === canonicalPath(managed.file));
    const skip = same === undefined ? foreignSkill(managed.file) : (same.skip ?? sameFile(managed.file, same));
    targets.push({ agent: null, file: managed.file, id: `skill:${skill}`, kind: "skill", managed, skill, skip });
  }
  return targets;
}

function sameFile(file: string, other: UserTarget): string {
  return `${file} is the same file as ${other.file} through a symbolic link, and the row of the ${rowName(other)} writes it`;
}

function foreignSkill(file: string): string | null {
  const text = readable(file);
  if (text === null || isUserSkill(text)) return null;
  return `${file} was not written by ari, so ari leaves it as it is; move it away to install ari's own`;
}

function hooksTwice(explicit: boolean, env: UserEnvironment): UserWarning {
  const settings = join(claudeHome(env), CLAUDE_SETTINGS);
  const message = `Cursor also runs Claude Code's hooks from ${settings}, so ari's session start would run twice there`;
  const fix = explicit
    ? "Leave cursor out of --agent; it runs Claude Code's user hook"
    : "Cursor was left out; Claude Code's user hook covers it";
  return { code: "hooks-twice", fix, message };
}

function homeRepository(env: UserEnvironment): UserWarning[] {
  const home = userHome(env);
  if (!existsSync(join(home, GIT_DIRECTORY)) || !existsSync(join(home, CONFIG_PATH))) return [];
  return [
    {
      code: "home-repository",
      fix: "Keep repositories that ari should not govern outside your home directory's repository, or set ari up per repository with 'ari install' instead",
      message: `${home} is a git repository that ari governs (it holds ${CONFIG_PATH}), so ari's session start speaks in every folder of your home directory that no other repository holds`,
    },
  ];
}

function checkRow(target: UserRow): InstallCheck {
  const name = target.kind === "skill" ? `user ${rowName(target)}` : `${target.agent ?? ""} user hooks`;
  try {
    const text = settingsText("/", target.file);
    const ok = target.kind === "skill" ? text === USER_SKILL_TEXT : userHooksInText(target.agent ?? CLAUDE, text);
    return ok
      ? { detail: target.file, hint: null, name, ok }
      : {
          detail: `${target.file} does not hold what ari wrote`,
          hint: `Run '${USER_INSTALL_COMMAND}' again`,
          name,
          ok,
        };
  } catch (error) {
    return { detail: errorMessage(error), hint: hintOf(error, RETRY_HINT), name, ok: false };
  }
}

function row(
  plan: UserPlan,
  target: UserTarget,
  action: TargetAction,
  reason: string | null,
  hint: string | null,
): UserRow {
  const { agent, file, id, kind, skill } = target;
  const undo = INSTALLED_ACTIONS.has(action) ? undoCommand(plan, target) : null;
  return { action, agent, file, hint, id, kind, link: linkOf(file), reason, skill, undo };
}

function undoCommand(plan: UserPlan, target: UserTarget): string {
  if (target.kind === "hooks") return `${USER_UNINSTALL_COMMAND} --agent ${target.agent ?? CLAUDE} --hooks`;
  const readers = USER_SKILL_READERS[target.skill ?? "claude"].filter((reader) => plan.agents.includes(reader));
  return `${USER_UNINSTALL_COMMAND} --agent ${readers.join(",")} --skills`;
}

function linkOf(file: string): string | null {
  const real = canonicalPath(file);
  return real === file ? null : real;
}

function actionOf(action: InstallAction): TargetAction {
  return action === "removed" ? "updated" : action;
}

function onPath(agent: UserAgent, env: UserEnvironment): boolean {
  return AGENT_BINARIES[agent].some((binary) => Bun.which(binary, { PATH: env.PATH ?? "" }) !== null);
}

function installedFor(agent: UserAgent, env: UserEnvironment): boolean {
  try {
    return userHooksInText(agent, settingsText("/", userHookPath(agent, env)));
  } catch {
    return false;
  }
}

function readable(file: string): string | null {
  try {
    return settingsText("/", file);
  } catch {
    return null;
  }
}
