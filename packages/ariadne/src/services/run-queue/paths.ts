import { realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { errorCode } from "@r5n/cli-core";
import { runGit, worktreeRoots } from "../repo";
import { STATE_DIRECTORY } from "../store";

export type RunPaths = {
  common: string;
  run: string;
  mainCheckout: string;
  lock: string;
  branch: string;
  tasks: string;
  reports: string;
  logs: string;
  locks: string;
};

export const RUN_DIRECTORY = "run";
export const LEASE_DIRECTORY = "tasks";
export const REPORT_DIRECTORY = "reports";
export const LOCK_FILE = "lock.json";
export const BRANCH_FILE = "branch.json";
export const JSON_EXTENSION = ".json";

const GIT_ENTRY = ".git";
const LOG_DIRECTORY = "logs";
const LOCKS_DIRECTORY = "locks";
const TASK_LOCKS_DIRECTORY = "tasks";
const LOCK_EXTENSION = ".lock";
const LOG_EXTENSION = ".log";
const NOT_FOUND = "ENOENT";

export async function runPaths(root: string): Promise<RunPaths> {
  const listed = await runGit(root, ["rev-parse", "--git-common-dir"]);
  const common = canonical(resolve(root, listed.stdout.trim()));
  const mainCheckout =
    basename(common) === GIT_ENTRY ? dirname(common) : canonical((await worktreeRoots(root))[0] ?? root);
  return pathsUnder(common, mainCheckout);
}

export function pathsUnder(common: string, mainCheckout: string): RunPaths {
  const run = join(common, STATE_DIRECTORY, RUN_DIRECTORY);
  return {
    branch: join(run, BRANCH_FILE),
    common,
    lock: join(run, LOCK_FILE),
    locks: join(run, LOCKS_DIRECTORY),
    logs: join(run, LOG_DIRECTORY),
    mainCheckout,
    reports: join(run, REPORT_DIRECTORY),
    run,
    tasks: join(run, LEASE_DIRECTORY),
  };
}

export function leasePath(paths: RunPaths, id: string): string {
  return join(paths.tasks, `${id}${JSON_EXTENSION}`);
}

export function leaseLockPath(paths: RunPaths, id: string): string {
  return join(paths.locks, TASK_LOCKS_DIRECTORY, `${id}${LOCK_EXTENSION}`);
}

export function runLockPath(paths: RunPaths, name: string): string {
  return join(paths.locks, `${name}${LOCK_EXTENSION}`);
}

export function reportPath(paths: RunPaths, run: string): string {
  return join(paths.reports, `${run}${JSON_EXTENSION}`);
}

export function logPath(paths: RunPaths, run: string, id: string): string {
  return join(paths.logs, run, `${id}${LOG_EXTENSION}`);
}

export function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return resolve(path);
    throw error;
  }
}
