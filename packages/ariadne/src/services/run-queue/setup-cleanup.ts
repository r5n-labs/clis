import { lstatSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Exit, errorMessage } from "@r5n/cli-core";
import { taskGit } from "./git";
import { STATUS_PATH_OFFSET, statusEntries } from "./worktree";

export type SetupSnapshot = ReadonlySet<string>;

const UNTRACKED = "??";
const UNSTAGED_CHANGES = [" M", " D", " T"];
const DIRECTORY_SUFFIX = "/";
const PARENT_SEGMENT = "..";

export async function setupSnapshot(worktree: string): Promise<SetupSnapshot | null> {
  try {
    return new Set(await statusEntries(worktree));
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

export async function restoreSetupOutput(worktree: string, before: SetupSnapshot): Promise<string | null> {
  try {
    const added = (await statusEntries(worktree)).filter((entry) => !before.has(entry));
    for (const entry of added) await restore(worktree, entry);
    return null;
  } catch (error) {
    return `ari could not undo what run.setup changed in ${worktree}: ${errorMessage(error)}`;
  }
}

async function restore(worktree: string, entry: string): Promise<void> {
  const code = entry.slice(0, STATUS_PATH_OFFSET - 1);
  const path = entry.slice(STATUS_PATH_OFFSET);
  if (!safePath(worktree, path)) return;
  if (code === UNTRACKED) return removeFile(join(worktree, path));
  if (UNSTAGED_CHANGES.includes(code)) await taskGit(worktree, ["checkout", "--quiet", "--", `:(literal)${path}`]);
}

function safePath(worktree: string, path: string): boolean {
  const segments = path.split("/");
  if (path.length === 0 || path.startsWith("/") || path.endsWith(DIRECTORY_SUFFIX)) return false;
  if (segments.some((segment) => segment === PARENT_SEGMENT || segment.length === 0)) return false;
  for (let depth = 1; depth < segments.length; depth++) {
    const ancestor = lstatSync(join(worktree, ...segments.slice(0, depth)), { throwIfNoEntry: false });
    if (ancestor === undefined) return true;
    if (!ancestor.isDirectory()) return false;
  }
  return true;
}

function removeFile(path: string): void {
  const stats = lstatSync(path, { throwIfNoEntry: false });
  if (stats === undefined || !(stats.isFile() || stats.isSymbolicLink())) return;
  unlinkSync(path);
}
