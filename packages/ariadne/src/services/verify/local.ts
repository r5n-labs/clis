import type { Task, TaskRecord } from "../../domain/types";
import { changedFilesSince, runGit, unpushedBoundary } from "../repo";
import { contractFile, readActive, recordFile, stateDirectory } from "../store";
import { fileAt, isAncestor, parentOf, statusAt, type TaskCommits } from "../task-history";
import { DONE, UNFINISHED, type VerifyWindow } from "./context";
import { recordAt, recordVersions, sameIncarnation } from "./record-history";
import { changedTaskIds, currentStatus, emptyWindow, idsOf, rangeCommits, TASK_FILES } from "./selection";

const SUCCESS = 0;
const NO_MERGE_BASE = 1;
const LINE_BREAK = "\n";

type TaskFiles = { record: string | null; contract: string | null };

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
  const own = window.ranged ? await ownPushed(root, head) : null;
  const kept: string[] = [];
  for (const id of unpushed) {
    if (id === active || !(await broughtInUnchanged(root, window, own, id))) kept.push(id);
  }
  return [...new Set([...(active === undefined ? [] : [active]), ...uncommitted, ...kept])];
}

async function broughtInUnchanged(
  root: string,
  window: VerifyWindow,
  own: string | null,
  id: string,
): Promise<boolean> {
  const { fork, head, policy } = window;
  const record = await recordAt(root, head, id);
  if (record === null || (record.status !== DONE && !UNFINISHED.has(record.status))) return false;
  const held = await taskFilesOf(root, head, id);
  if (held === null || held.record === null || held.contract === null) return false;
  let merged: string | null = null;
  for (const pushed of policy) {
    if (record.status !== DONE && (await recordAt(root, pushed, id))?.status === DONE) return false;
    if (pushed !== own && sameFiles(await taskFilesOf(root, pushed, id), held)) merged = pushed;
  }
  if (merged === null || (record.status === DONE && !(await finishedLater(root, merged, record)))) return false;
  if (own === null) return true;
  const owned = await taskFilesOf(root, own, id);
  return sameFiles(owned, held) || sameFiles(owned, fork === null ? null : await taskFilesOf(root, fork, id));
}

async function finishedLater(root: string, pushed: string, record: TaskRecord): Promise<boolean> {
  const versions = (await recordVersions(root, record.id, pushed)).filter((version) =>
    sameIncarnation(version.record, record),
  );
  const started = versions.find((version) => version.record.base !== null);
  const finish = versions.find((version) => version.record.status === DONE);
  return started !== undefined && finish !== undefined && started.commit !== finish.commit;
}

async function ownPushed(root: string, head: string): Promise<string | null> {
  const listed = await runGit(root, ["rev-list", "--first-parent", head, "--not", "--remotes"]);
  const oldest = listed.stdout.split(LINE_BREAK).findLast((line) => line.length > 0);
  return oldest === undefined ? null : parentOf(root, oldest);
}

async function taskFilesOf(root: string, commit: string, id: string): Promise<TaskFiles | null> {
  const record = await fileAt(root, commit, recordFile(id));
  const contract = await fileAt(root, commit, contractFile(id));
  return record === null && contract === null ? null : { contract, record };
}

function sameFiles(left: TaskFiles | null, right: TaskFiles | null): boolean {
  return left?.record === right?.record && left?.contract === right?.contract;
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
