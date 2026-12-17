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

export async function taskChanges(input: ChangesInput): Promise<TaskChanges> {
  const { commits, record, root, target } = input;
  const { base } = record;
  if (base === null) return unknown("the record has no base commit");
  const present = await hasCommit(root, base);
  if (commits === null) return unfinishedChanges(input, base, present);
  const { finished, started } = commits;
  const reachable = present && (await isAncestor(root, base, finished));
  const branch = target === null ? null : await commonAncestor(root, target, finished);
  if (branch === null || branch === finished) return mergedChanges(input, commits, reachable ? base : null);
  const from = reachable
    ? await nearest(root, await integratedBase(root, base, target, finished), input.otherFinishes, started)
    : await nearest(root, branch, input.otherFinishes, finished);
  return known(await changedFilesBetween(root, from, finished));
}

async function unfinishedChanges(input: ChangesInput, base: string, present: boolean): Promise<TaskChanges> {
  const { head, root, started, target } = input;
  const reachable = present && (await isAncestor(root, base, head));
  const before = reachable || started === null ? null : await parentOf(root, started);
  if (before === null && !present) return missing(base);
  const from = before ?? (await integratedBase(root, base, target, head));
  return known(input.workingTree ? await changedFilesSince(root, from) : await changedFilesBetween(root, from, head));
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

async function mergedChanges(input: ChangesInput, commits: TaskCommits, base: string | null): Promise<TaskChanges> {
  const { record, root } = input;
  const { finished, started } = commits;
  if (base === null && (await isShallow(root))) return missing(record.base);
  const before = await parentOf(root, started);
  const own = before === null ? null : await changedFilesBetween(root, before, finished);
  if (base === null) return own === null ? missing(record.base) : known(own);
  const sinceBase = await changedFilesBetween(root, base, finished);
  return known(own === null ? sinceBase : sinceBase.filter((path) => own.includes(path)));
}

function known(files: string[]): TaskChanges {
  return { files, problem: null };
}

function unknown(problem: string): TaskChanges {
  return { files: [], problem };
}

function missing(base: string | null): TaskChanges {
  return unknown(`the base commit ${base} is not in this clone; fetch the full history`);
}
