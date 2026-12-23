import type { Task } from "../../domain/types";
import { changedFilesSince, runGit, unpushedBoundary } from "../repo";
import { readActive, stateDirectory } from "../store";
import { isAncestor, statusAt, type TaskCommits } from "../task-history";
import { DONE, type VerifyWindow } from "./context";
import { changedTaskIds, currentStatus, emptyWindow, idsOf, rangeCommits, TASK_FILES } from "./selection";

const SUCCESS = 0;
const NO_MERGE_BASE = 1;
const LINE_BREAK = "\n";

export async function localWindow(root: string, head: string): Promise<VerifyWindow> {
  const boundary = await unpushedBoundary(root, head);
  if (boundary === null) return emptyWindow("local", head);
  const newest = await newestOf(root, boundary);
  const fork = await forkOf(root, newest);
  const commits = fork === null ? null : await rangeCommits(root, fork, head);
  return { commits, fork, head, mode: "local", policy: newest, ranged: true, target: fork };
}

async function newestOf(root: string, boundary: readonly string[]): Promise<string[]> {
  if (boundary.length < 2) return [...boundary];
  const listed = await runGit(root, ["merge-base", "--independent", ...boundary]);
  const newest = new Set(listed.stdout.split(LINE_BREAK).filter((line) => line.length > 0));
  return boundary.filter((commit) => newest.has(commit));
}

export async function isPushedSquash(
  root: string,
  window: VerifyWindow,
  commits: TaskCommits | null,
): Promise<boolean> {
  if (window.mode !== "local" || commits === null || commits.started !== commits.finished) return false;
  for (const pushed of window.policy) if (await isAncestor(root, commits.finished, pushed)) return true;
  return false;
}

export async function localIds(
  root: string,
  window: VerifyWindow,
  readable: ReadonlyMap<string, Task>,
): Promise<string[]> {
  const { head } = window;
  const active = readActive(await stateDirectory(root))?.task;
  const uncommitted: string[] = [];
  for (const id of idsOf(await changedFilesSince(root, head), ...TASK_FILES)) {
    const now = await currentStatus(root, id, head, readable);
    if (now === DONE || (await statusAt(root, head, id)) === DONE) uncommitted.push(id);
  }
  const unpushed = window.ranged ? await changedTaskIds(root, window, readable) : [];
  return [...new Set([...(active === undefined ? [] : [active]), ...uncommitted, ...unpushed])];
}

async function forkOf(root: string, boundary: readonly string[]): Promise<string | null> {
  const [first] = boundary;
  if (first === undefined) return null;
  if (boundary.length === 1) return first;
  const args = ["merge-base", "--octopus", ...boundary];
  const result = await runGit(root, args, { allowedExitCodes: [SUCCESS, NO_MERGE_BASE] });
  const fork = result.stdout.trim();
  return result.exitCode === SUCCESS && fork.length > 0 ? fork : null;
}
