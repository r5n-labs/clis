import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import {
  acquireFileLock,
  type LedgerWriteLock,
  LockHeldError,
  type LockSubject,
  releaseFileLock,
  resolveLedgerPaths,
} from "../release-ledger";

export const RELEASE_IN_PROGRESS = "ReleaseInProgress";

const RUN_LOCK_FILE = "release-run.lock";
const RUN_LOCK: LockSubject = { heldBy: "Another release holds the release run lock", name: "release run lock" };

export async function resolveReleaseRunLockPath(cwd: string = process.cwd()): Promise<string> {
  const { releaseDirectory } = await resolveLedgerPaths(cwd);
  return join(dirname(releaseDirectory), RUN_LOCK_FILE);
}

export async function withReleaseRunLock<T>(run: () => Promise<T>, cwd: string = process.cwd()): Promise<T> {
  const lock = await acquireReleaseRunLock(cwd);
  let outcome: { value: T };
  try {
    outcome = { value: await run() };
  } catch (error) {
    return releaseAfterFailure(lock, error);
  }
  await releaseFileLock(lock);
  return outcome.value;
}

async function acquireReleaseRunLock(cwd: string): Promise<LedgerWriteLock> {
  const lockPath = await resolveReleaseRunLockPath(cwd);
  await mkdir(dirname(lockPath), { recursive: true });
  try {
    return await acquireFileLock(lockPath, RUN_LOCK);
  } catch (error) {
    if (!(error instanceof LockHeldError)) throw error;
    throw new Exit(
      "Another release is running in this repository",
      `Wait for the other ${CLI_BIN} roll to finish, then run this command again; a lock left by a process that has exited is recovered automatically`,
      1,
      { cause: error, tag: RELEASE_IN_PROGRESS },
    );
  }
}

async function releaseAfterFailure(lock: LedgerWriteLock, error: unknown): Promise<never> {
  try {
    await releaseFileLock(lock);
  } catch (releaseError) {
    throw new AggregateError([error, releaseError], "The release failed and its run lock could not be released");
  }
  throw error;
}
