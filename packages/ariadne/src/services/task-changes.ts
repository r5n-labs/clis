import type { TaskRecord } from "../domain/types";
import { changedFilesBetween, changedFilesSince } from "./repo";
import {
  commitsBetween,
  commonAncestor,
  hasCommit,
  isAncestor,
  isShallow,
  parentOf,
  type TaskCommits,
} from "./task-history";

export type ChangesInput = {
  root: string;
  record: TaskRecord;
  commits: TaskCommits | null;
  started: string | null;
  head: string;
  target: string | null;
  otherFinishes: readonly string[];
  workingTree: boolean;
};

export type TaskChanges = { files: string[]; problem: string | null };
export type TaskWindow = { from: string; to: string; within: string | null; workingTree: boolean };
export type WindowResult = { window: TaskWindow; problem: null } | { window: null; problem: string };

export async function taskChanges(input: ChangesInput): Promise<TaskChanges> {
  const result = await taskWindow(input);
  if (result.window === null) return { files: [], problem: result.problem };
  return { files: await windowFiles(input.root, result.window), problem: null };
}

export async function taskWindow(input: ChangesInput): Promise<WindowResult> {
  const { commits, record, root, target } = input;
  const { base } = record;
  if (base === null) return unknown("the record has no base commit");
  const present = await hasCommit(root, base);
  if (commits === null) return unfinishedWindow(input, base, present);
  const { finished, started } = commits;
  const reachable = present && (await isAncestor(root, base, finished));
  const branch = target === null ? null : await commonAncestor(root, target, finished);
  if (branch === null || branch === finished) return mergedWindow(input, commits, reachable ? base : null);
  const from = reachable
    ? await nearest(root, await integratedBase(root, base, target, finished), input.otherFinishes, started)
    : await nearest(root, branch, input.otherFinishes, finished);
  return known({ from, to: finished, within: null, workingTree: false });
}

async function windowFiles(root: string, { from, to, within, workingTree }: TaskWindow): Promise<string[]> {
  const files = workingTree ? await changedFilesSince(root, from) : await changedFilesBetween(root, from, to);
  if (within === null) return files;
  const own = await changedFilesBetween(root, within, to);
  return files.filter((path) => own.includes(path));
}

async function unfinishedWindow(input: ChangesInput, base: string, present: boolean): Promise<WindowResult> {
  const { head, root, started, target } = input;
  const reachable = present && (await isAncestor(root, base, head));
  const before = reachable || started === null ? null : await parentOf(root, started);
  if (before === null && !present) return missing(base);
  const from = before ?? (await integratedBase(root, base, target, head));
  return known({ from, to: head, within: null, workingTree: input.workingTree });
}

async function integratedBase(root: string, base: string, target: string | null, tip: string): Promise<string> {
  const branch = target === null ? null : await commonAncestor(root, target, tip);
  return branch !== null && (await isAncestor(root, base, branch)) ? branch : base;
}

async function nearest(root: string, branch: string, finishes: readonly string[], tip: string): Promise<string> {
  let best = { commit: branch, distance: await commitsBetween(root, branch, tip) };
  for (const commit of finishes) {
    if (commit === tip || !(await isAncestor(root, branch, commit)) || !(await isAncestor(root, commit, tip))) continue;
    const distance = await commitsBetween(root, commit, tip);
    if (distance < best.distance) best = { commit, distance };
  }
  return best.commit;
}

async function mergedWindow(input: ChangesInput, commits: TaskCommits, base: string | null): Promise<WindowResult> {
  const { record, root } = input;
  const { finished, started } = commits;
  if (base === null && (await isShallow(root))) return missing(record.base);
  const before = await parentOf(root, started);
  if (base !== null) return known({ from: base, to: finished, within: before, workingTree: false });
  return before === null
    ? missing(record.base)
    : known({ from: before, to: finished, within: null, workingTree: false });
}

function known(window: TaskWindow): WindowResult {
  return { problem: null, window };
}

function unknown(problem: string): WindowResult {
  return { problem, window: null };
}

function missing(base: string | null): WindowResult {
  return unknown(`the base commit ${base} is not in this clone; fetch the full history`);
}
