import { existsSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { ActivePointer, TaskStatus } from "../domain/types";
import { worktreeRoots } from "./repo";
import { revision } from "./run-queue/git";
import { readableLeases } from "./run-queue/lease";
import { runPaths } from "./run-queue/paths";
import { statusesAt } from "./run-queue/tip";
import { readActive, readRecord, stateDirectory } from "./store";

export const TASK_HELD_ELSEWHERE = "TaskHeldElsewhere";

const NOT_FOUND = "ENOENT";
const DONE = "done";
const HOLDING: ReadonlySet<TaskStatus> = new Set(["active", "blocked"]);

export async function claimsElsewhere(root: string): Promise<Map<string, string>> {
  const here = canonicalPath(root);
  const claims = new Map<string, string>();
  for (const worktree of await worktreeRoots(root)) {
    if (canonicalPath(worktree) === here) continue;
    const pointer = readOtherPointer(await stateDirectory(worktree));
    if (pointer === null || claims.has(pointer.task) || !holdsThere(worktree, pointer.task)) continue;
    claims.set(pointer.task, worktree);
  }
  for (const lease of readableLeases(await runPaths(root))) {
    if (canonicalPath(lease.worktree) === here || !existsSync(lease.worktree)) continue;
    if (!claims.has(lease.task)) claims.set(lease.task, lease.worktree);
  }
  return claims;
}

function readOtherPointer(state: string): ActivePointer | null {
  try {
    return readActive(state);
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

function holdsThere(worktree: string, id: string): boolean {
  try {
    return HOLDING.has(readRecord(worktree, id).status);
  } catch (error) {
    if (error instanceof Exit || errorCode(error) !== undefined) return true;
    throw error;
  }
}

function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return resolve(path);
    throw error;
  }
}

export async function doneOnBranch(root: string, branch: string): Promise<Set<string>> {
  const tip = await revision(root, `refs/heads/${branch}`);
  if (tip === null) return new Set();
  const statuses = await statusesAt(root, tip);
  return new Set([...statuses].flatMap(([id, status]) => (status === DONE ? [id] : [])));
}

export async function requireHeldHere(root: string, id: string): Promise<void> {
  if (readOtherPointer(await stateDirectory(root))?.task === id) return;
  const holder = (await claimsElsewhere(root)).get(id);
  if (holder === undefined) return;
  throw new Exit(
    `Task "${id}" runs in the worktree at ${holder}`,
    `Run the same 'ari approve' command in ${holder}`,
    FAILURE_EXIT_CODE,
    { tag: TASK_HELD_ELSEWHERE },
  );
}
