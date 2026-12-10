import { readFileSync, rmSync } from "node:fs";
import { hostname } from "node:os";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import {
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  ValidationError,
  withValidation,
} from "../../domain/validate";
import { ownerAlive } from "../process-identity";
import { withLock } from "../record-lock";
import { writeAtomically, writeExclusively } from "../store";
import { stateHint } from "./lease-schema";
import { type RunPaths, runLockPath } from "./paths";

export type RunLock = {
  version: typeof LOCK_VERSION;
  run: string;
  pid: number;
  host: string;
  start: string | null;
  root: string;
  branch: string;
  startedAt: string;
};
export type TakenLock = { lock: RunLock; tookOver: RunLock | null };

export const RUN_IN_PROGRESS = "RunInProgress";
export const RUN_IN_TASK_WORKTREE = "RunInTaskWorktree";

const LOCK_VERSION = 1;
const LOCK_KEYS = ["version", "run", "pid", "host", "start", "root", "branch", "startedAt"];
const NOT_FOUND = "ENOENT";
const TAKE_OVER_LOCK = "lock";

export function readRunLock(paths: RunPaths): RunLock | null {
  let text: string;
  try {
    text = readFileSync(paths.lock, "utf8");
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    throw error;
  }
  const hint = stateHint(paths.lock);
  return withValidation(`run lock ${paths.lock}`, hint, () => {
    const raw = readObject(parsedJson(text, paths.lock), "lock", LOCK_KEYS);
    const version = readPositiveInteger(raw.version, "version");
    if (version !== LOCK_VERSION) throw new ValidationError(`version ${version} is not supported`);
    return {
      branch: readString(raw.branch, "branch"),
      host: readString(raw.host, "host"),
      pid: readPositiveInteger(raw.pid, "pid"),
      root: readString(raw.root, "root"),
      run: readString(raw.run, "run"),
      start: readNullableString(raw.start, "start"),
      startedAt: readString(raw.startedAt, "startedAt"),
      version: LOCK_VERSION,
    };
  });
}

export function refuseLiveLock(paths: RunPaths): void {
  const current = readRunLock(paths);
  if (current !== null && lockLives(current)) throw inProgress(paths, current);
}

export function takeRunLock(paths: RunPaths, fields: Omit<RunLock, "version" | "host">): TakenLock {
  const lock: RunLock = { ...fields, host: hostname(), version: LOCK_VERSION };
  const text = stableStringify(lock);
  if (publishExclusively(paths, text)) return { lock, tookOver: null };
  return withLock(runLockPath(paths, TAKE_OVER_LOCK), "the run lock", () => {
    for (;;) {
      const current = readRunLock(paths);
      if (current !== null && lockLives(current)) throw inProgress(paths, current);
      if (current !== null) {
        writeAtomically(paths.lock, text);
        return { lock, tookOver: current };
      }
      if (publishExclusively(paths, text)) return { lock, tookOver: null };
    }
  });
}

function publishExclusively(paths: RunPaths, text: string): boolean {
  try {
    writeExclusively(paths.lock, text, () => new LockExists());
    return true;
  } catch (error) {
    if (error instanceof LockExists) return false;
    throw error;
  }
}

export function releaseRunLock(paths: RunPaths, run: string): void {
  try {
    if (readRunLock(paths)?.run === run) rmSync(paths.lock, { force: true });
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
  }
}

function lockLives(lock: RunLock): boolean {
  return lock.host !== hostname() || ownerAlive({ pid: lock.pid, start: lock.start });
}

function inProgress(paths: RunPaths, lock: RunLock): Exit {
  if (lock.host !== hostname()) {
    return new Exit(
      `Another ari run (pid ${lock.pid}, started ${lock.startedAt}) is running tasks from ${lock.root} on host ${lock.host}`,
      `If no ari run is running on ${lock.host}, delete ${paths.lock}`,
      FAILURE_EXIT_CODE,
      { tag: RUN_IN_PROGRESS },
    );
  }
  return new Exit(
    `Another ari run (pid ${lock.pid}, started ${lock.startedAt}) is running tasks from ${lock.root}`,
    "Wait for it, or run 'ari run --report' to follow it",
    FAILURE_EXIT_CODE,
    { tag: RUN_IN_PROGRESS },
  );
}

function parsedJson(text: string, path: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError(`${path} is not valid JSON`);
  }
}

class LockExists extends Error {}
