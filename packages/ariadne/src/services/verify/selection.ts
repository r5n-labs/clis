import { existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { matchesAny } from "../../domain/glob";
import type { Task, TaskRecord } from "../../domain/types";
import { resolveCommit, runGit, splitNul } from "../repo";
import { CONTRACT_GLOB, isTaskId, RECORD_GLOB, readRecord, recordFile, recordIds } from "../store";
import { commonAncestor, isShallow, statusAt } from "../task-history";
import { DONE, type VerifyModeKind, type VerifyWindow } from "./context";

export type WorkingRecord = { readable: boolean; record: TaskRecord | null };

export const HEAD = "HEAD";
export const TASK_FILES = [RECORD_GLOB, CONTRACT_GLOB];

const LINE_BREAK = "\n";
const TASKS_DIRECTORY = ".ari/tasks/";
const OCCUPYING: ReadonlySet<unknown> = new Set(["active", "blocked", DONE]);

export function isOccupying(status: unknown): boolean {
  return OCCUPYING.has(status);
}

export async function baseWindow(root: string, ref: string, head: string): Promise<VerifyWindow> {
  const target = await resolveCommit(root, ref);
  const fork = await commonAncestor(root, target, head);
  if (fork === null) return missingFork(root, ref);
  const commits = await rangeCommits(root, fork, head);
  return { commits, fork, head, mode: "base", policy: [target], ranged: true, target };
}

export function allWindow(head: string): VerifyWindow {
  return { commits: null, fork: null, head, mode: "all", policy: [], ranged: true, target: null };
}

export async function rangeCommits(root: string, fork: string, head: string): Promise<ReadonlySet<string>> {
  const listed = await runGit(root, ["rev-list", `${fork}..${head}`]);
  return new Set(listed.stdout.split(LINE_BREAK).filter((line) => line.length > 0));
}

export async function startPositions(root: string, window: VerifyWindow): Promise<Map<string, number>> {
  const { fork, head } = window;
  const range = fork === null ? head : `${fork}..${head}`;
  const listed = await runGit(root, ["rev-list", "--topo-order", "--reverse", range]);
  const commits = listed.stdout.split(LINE_BREAK).filter((line) => line.length > 0);
  const positions = new Map(commits.map((commit, index) => [commit, index + 1]));
  if (fork !== null) positions.set(fork, 0);
  return positions;
}

export async function changedTaskIds(
  root: string,
  window: VerifyWindow,
  readable: ReadonlyMap<string, Task>,
): Promise<string[]> {
  const { fork, head } = window;
  const changed = fork === null ? await taskFilesAt(root, head) : await changedTaskFiles(root, fork, head);
  const records = new Set(idsOf(changed, RECORD_GLOB));
  const kept: string[] = [];
  for (const id of idsOf(changed, ...TASK_FILES)) {
    if (records.has(id) || isOccupying(await currentStatus(root, id, fork ?? head, readable))) kept.push(id);
  }
  return kept;
}

export async function doneIds(root: string, head: string, readable: ReadonlyMap<string, Task>): Promise<string[]> {
  const kept: string[] = [];
  for (const id of recordIds(root)) if ((await currentStatus(root, id, head, readable)) === DONE) kept.push(id);
  return kept;
}

export async function currentStatus(
  root: string,
  id: string,
  commit: string,
  readable: ReadonlyMap<string, Task>,
): Promise<unknown> {
  const task = readable.get(id);
  if (task !== undefined) return task.record.status;
  const { readable: parsed, record } = workingRecord(root, id);
  if (!parsed) return DONE;
  return record === null ? statusAt(root, commit, id) : record.status;
}

export function workingRecord(root: string, id: string): WorkingRecord {
  if (!existsSync(join(root, recordFile(id)))) return { readable: true, record: null };
  try {
    return { readable: true, record: readRecord(root, id) };
  } catch (error) {
    if (error instanceof Exit) return { readable: false, record: null };
    throw error;
  }
}

export function idsOf(paths: readonly string[], ...globs: string[]): string[] {
  const ids = paths.filter((path) => matchesAny(path, globs)).map((path) => basename(path, extname(path)));
  return [...new Set(ids)].filter(isTaskId).sort(compareStrings);
}

export function emptyWindow(mode: VerifyModeKind, head: string): VerifyWindow {
  return { commits: new Set(), fork: head, head, mode, policy: [], ranged: false, target: null };
}

async function changedTaskFiles(root: string, fork: string, head: string): Promise<string[]> {
  const args = ["diff", "--name-only", "--no-renames", "-z", fork, head, "--", ...TASK_FILES];
  return splitNul((await runGit(root, args)).stdout);
}

export async function taskFilesAt(root: string, commit: string): Promise<string[]> {
  return splitNul((await runGit(root, ["ls-tree", "-r", "-z", "--name-only", commit, "--", TASKS_DIRECTORY])).stdout);
}

async function missingFork(root: string, ref: string): Promise<never> {
  if (await isShallow(root)) {
    throw new Exit(
      `this shallow clone does not reach the merge base of ${ref} and HEAD`,
      `Fetch the full history (fetch-depth: 0 with actions/checkout), then run 'ari verify --base ${ref}' again`,
      FAILURE_EXIT_CODE,
      { tag: "VerifyHistoryMissing" },
    );
  }
  throw new Exit(
    `${ref} and HEAD share no history`,
    "Pass the branch that this one grew from, such as the branch that it merges into",
    FAILURE_EXIT_CODE,
    { tag: "VerifyNoCommonHistory" },
  );
}
