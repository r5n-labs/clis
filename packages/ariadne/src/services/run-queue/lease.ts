import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename } from "node:path";
import { Exit, errorCode } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { stableStringify } from "../../domain/json";
import { withLock } from "../record-lock";
import { isTaskId, writeAtomically } from "../store";
import {
  type Lease,
  NO_INTERRUPTED_RUNS,
  NO_SKIPPED_RUNS,
  NOT_INTERRUPTED,
  parseLease,
  stateHint,
} from "./lease-schema";
import { JSON_EXTENSION, leaseLockPath, leasePath, type RunPaths } from "./paths";

const NOT_FOUND = "ENOENT";

export function readLease(paths: RunPaths, id: string): Lease | null {
  return readLeaseFile(leasePath(paths, id));
}

export function leaseIds(paths: RunPaths): string[] {
  if (!existsSync(paths.tasks)) return [];
  return readdirSync(paths.tasks)
    .filter((name) => name.endsWith(JSON_EXTENSION))
    .map((name) => basename(name, JSON_EXTENSION))
    .filter(isTaskId)
    .sort(compareStrings);
}

export function listLeases(paths: RunPaths): Lease[] {
  return leaseIds(paths).flatMap((id) => {
    const lease = readLease(paths, id);
    return lease === null ? [] : [lease];
  });
}

export function readableLeases(paths: RunPaths): Lease[] {
  return leaseIds(paths).flatMap((id) => {
    try {
      const lease = readLease(paths, id);
      return lease === null ? [] : [lease];
    } catch (error) {
      if (error instanceof Exit) return [];
      throw error;
    }
  });
}

export function writeLease(paths: RunPaths, lease: Lease): Lease {
  return withLeaseLock(paths, lease.task, () => storeLease(paths, lease));
}

export function updateLease(paths: RunPaths, id: string, change: (lease: Lease) => Lease): Lease | null {
  return withLeaseLock(paths, id, () => {
    const current = readLease(paths, id);
    return current === null ? null : storeLease(paths, change(current));
  });
}

export function storeLease(paths: RunPaths, lease: Lease): Lease {
  const { interrupted, interruptedRuns, skippedRuns, ...rest } = lease;
  const stored = {
    ...rest,
    ...(skippedRuns === NO_SKIPPED_RUNS ? {} : { skippedRuns }),
    ...(interrupted === NOT_INTERRUPTED ? {} : { interrupted }),
    ...(interruptedRuns === NO_INTERRUPTED_RUNS ? {} : { interruptedRuns }),
  };
  writeAtomically(leasePath(paths, lease.task), stableStringify(stored));
  return lease;
}

export function removeLease(paths: RunPaths, id: string): void {
  withLeaseLock(paths, id, () => rmSync(leasePath(paths, id), { force: true }));
}

export function withLeaseLock<T>(paths: RunPaths, id: string, use: () => T): T {
  return withLock(leaseLockPath(paths, id), `the run lease of task "${id}"`, use);
}

function readLeaseFile(path: string): Lease | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    throw error;
  }
  try {
    return parseLease(JSON.parse(text), path);
  } catch (error) {
    if (error instanceof Exit) throw error;
    throw new Exit(`${path} is not valid JSON`, stateHint(path));
  }
}
