import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { FATAL, gitPath, SUCCESS } from "../repo";
import {
  hiddenLocationHint,
  hiddenLocationMessage,
  type Listed,
  leftModulesReason,
  missingLocationReason,
  registrationReason,
} from "./actions";
import { git, lastLines, taskGit } from "./git";
import { linkedPathOf, RUN_WORKTREES_LOCATION, realPathOf } from "./location";
import { isFileError, TASK_UNREADABLE } from "./task-view";

export type Registration = { path: string; locked: boolean };
export type Removal = { removed: true } | { removed: false; reason: string };

type Entry = Registration & { listed: boolean };

const NUL = "\0";
const WORKTREE_FIELD = "worktree ";
const BARE_FIELD = "bare";
const LOCKED_FIELD = "locked";
const PRUNABLE_FIELD = "prunable";
const NOT_IGNORED = 1;
const LIST_ARGS = ["worktree", "list", "--porcelain", "-z"];
const ADMIN_DIRECTORIES = "worktrees";
const GITDIR_FILE = "gitdir";
const MODULES_DIRECTORY = "modules";
const UNREADABLE_HINT = "Make it readable, then run 'ari run --all' again";

export async function listedWorktrees(root: string): Promise<string[]> {
  return entries((await git(root, LIST_ARGS)).stdout)
    .filter((entry) => entry.listed)
    .map((entry) => entry.path);
}

export async function registeredWorktrees(root: string): Promise<Registration[]> {
  return entries((await taskGit(root, LIST_ARGS)).stdout).map(({ locked, path }) => ({ locked, path }));
}

export async function registrationOf(root: string, worktree: string): Promise<Registration | null> {
  const wanted = realPathOf(worktree);
  return (await registeredWorktrees(root)).find((entry) => realPathOf(entry.path) === wanted) ?? null;
}

export async function registrationLocked(root: string, worktree: string): Promise<boolean> {
  try {
    return (await registrationOf(root, worktree))?.locked ?? false;
  } catch (error) {
    if (error instanceof Exit) return false;
    throw error;
  }
}

export async function removeRegistration(root: string, worktree: string): Promise<Removal> {
  const registration = await registrationOf(root, worktree);
  if (registration === null) return { removed: true };
  const { locked, path } = registration;
  const modules = leftModules(await adminDirectories(root), path);
  const location = dirname(worktree);
  if (!existsSync(location)) return refused(missingLocationReason(location, { locked, modules, path }, root));
  if (modules !== null) return refused(leftModulesReason(path, modules, locked, root));
  const result = await taskGit(root, ["worktree", "remove", path], [SUCCESS, NOT_IGNORED, FATAL]);
  if (result.exitCode === SUCCESS) return { removed: true };
  return refused(registrationReason(lastLines(result.stderr || result.stdout, 1), path, locked, root));
}

export async function requireVisibleLocation(root: string, location: string): Promise<void> {
  if (existsSync(location)) return;
  const place = `${linkedPathOf(location)}${sep}`;
  const inside = (await registeredWorktrees(root)).filter((entry) => linkedPathOf(entry.path).startsWith(place));
  if (inside.length === 0) return;
  const admins = await adminDirectories(root);
  const listed: Listed[] = inside.map((entry) => ({ ...entry, modules: leftModules(admins, entry.path) }));
  throw new Exit(
    hiddenLocationMessage(
      location,
      inside.map((entry) => entry.path),
    ),
    hiddenLocationHint(listed, root),
    FAILURE_EXIT_CODE,
    { tag: RUN_WORKTREES_LOCATION },
  );
}

function refused(reason: string): Removal {
  return { reason, removed: false };
}

async function adminDirectories(root: string): Promise<string[]> {
  const directory = await gitPath(root, ADMIN_DIRECTORIES, (cwd, args) => taskGit(cwd, args));
  if (!existsSync(directory)) return [];
  return readable(directory, () => readdirSync(directory)).map((name) => join(directory, name));
}

function leftModules(admins: readonly string[], worktree: string): string | null {
  const wanted = realPathOf(worktree);
  const admin = admins.find((candidate) => administers(candidate, wanted));
  const modules = admin === undefined ? null : join(admin, MODULES_DIRECTORY);
  return modules !== null && existsSync(modules) ? modules : null;
}

function administers(admin: string, worktree: string): boolean {
  const file = join(admin, GITDIR_FILE);
  if (!existsSync(file)) return false;
  const pointer = readable(file, () => readFileSync(file, "utf8"));
  return realPathOf(dirname(resolve(admin, pointer.trim()))) === worktree;
}

function readable<T>(path: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (!isFileError(error)) throw error;
    throw new Exit(`${path} cannot be read: ${error.message}`, UNREADABLE_HINT, FAILURE_EXIT_CODE, {
      cause: error,
      tag: TASK_UNREADABLE,
    });
  }
}

function entries(stdout: string): Entry[] {
  const found: Entry[] = [];
  let current: Entry | null = null;
  for (const field of [...stdout.split(NUL), ""]) {
    if (field.startsWith(WORKTREE_FIELD)) {
      current = { listed: true, locked: false, path: field.slice(WORKTREE_FIELD.length) };
      continue;
    }
    if (current === null) continue;
    if (field === "") {
      found.push(current);
      current = null;
    } else if (field === BARE_FIELD || isField(field, PRUNABLE_FIELD)) {
      current.listed = false;
    } else if (isField(field, LOCKED_FIELD)) {
      current.locked = true;
    }
  }
  return found;
}

function isField(field: string, name: string): boolean {
  return field === name || field.startsWith(`${name} `);
}
