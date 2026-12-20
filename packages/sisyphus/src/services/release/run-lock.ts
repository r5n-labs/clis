import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { attempt, Exit, errorMessage, hasErrorCode, log } from "@r5n/cli-core";
import { fail, number, object, string } from "banditypes";
import { CLI_BIN } from "../../constants";
import {
  acquireFileLock,
  getProcessLiveness,
  getProcessStartedAt,
  type LedgerWriteLock,
  LockHeldError,
  type LockSubject,
  PROCESS_IDENTITY_PATTERN,
  type ProcessIdentity,
  releaseFileLock,
  resolveLedgerPaths,
} from "../release-ledger";

export const RELEASE_IN_PROGRESS = "ReleaseInProgress";

const RUN_LOCK_FILE = "release-run.lock";
const PUSH_RECORD_SUFFIX = ".push";
const PUSH_RECORD_MODE = 0o600;
const RUN_LOCK: LockSubject = { heldBy: "Another release holds the release run lock", name: "release run lock" };

const pushRecordSchema = object({
  hostname: string(),
  pid: number().map((pid) => (Number.isSafeInteger(pid) && pid > 0 ? pid : fail())),
  processStartedAt: string().map((startedAt) => (PROCESS_IDENTITY_PATTERN.test(startedAt) ? startedAt : fail())),
});

type PushRecord = ProcessIdentity & { hostname: string };

export async function resolveReleaseRunLockPath(cwd: string = process.cwd()): Promise<string> {
  const { releaseDirectory } = await resolveLedgerPaths(cwd);
  return join(dirname(releaseDirectory), RUN_LOCK_FILE);
}

export async function resolveReleasePushRecordPath(cwd: string = process.cwd()): Promise<string> {
  return `${await resolveReleaseRunLockPath(cwd)}${PUSH_RECORD_SUFFIX}`;
}

export async function withReleaseRunLock<T>(run: () => Promise<T>, cwd: string = process.cwd()): Promise<T> {
  const lock = await acquireReleaseRunLock(cwd);
  try {
    await assertNoLiveReleasePush(cwd);
    return await run();
  } finally {
    await releaseOrWarn(lock);
  }
}

export async function recordReleasePush(pid: number, cwd: string = process.cwd()): Promise<void> {
  const processStartedAt = getProcessStartedAt(pid);
  if (!processStartedAt) return;
  const recordPath = await resolveReleasePushRecordPath(cwd);
  const record: PushRecord = { hostname: hostname(), pid, processStartedAt };
  const temporaryPath = `${recordPath}.${process.pid}.tmp`;
  try {
    await writeFile(temporaryPath, `${JSON.stringify(record)}\n`, { mode: PUSH_RECORD_MODE });
    await rename(temporaryPath, recordPath);
  } catch (error) {
    await rm(temporaryPath, { force: true });
    throw new Error(`Failed to record release push process ${pid} at ${recordPath}: ${errorMessage(error)}`, {
      cause: error,
    });
  }
}

export async function clearReleasePush(cwd: string = process.cwd()): Promise<void> {
  await rm(await resolveReleasePushRecordPath(cwd), { force: true });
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
      `Wait for the other ${CLI_BIN} roll to finish, then run this command again. A lock left by a process that has exited on this host is recovered automatically; a lock from another host stays until you remove ${lockPath} and its sidecar files after making sure no release runs there`,
      1,
      { cause: error, tag: RELEASE_IN_PROGRESS },
    );
  }
}

async function assertNoLiveReleasePush(cwd: string): Promise<void> {
  const recordPath = await resolveReleasePushRecordPath(cwd);
  const record = await readPushRecord(recordPath);
  if (record === null) return;
  const removeHint = `remove ${recordPath} and run this command again`;
  if (record === "malformed") {
    throw createPushInProgressError(
      "The record of an earlier release push is unreadable",
      `Make sure no git push of the release is still running, then ${removeHint}`,
    );
  }
  if (record.hostname !== hostname()) {
    throw createPushInProgressError(
      "A release push started on another host may still be running",
      `Once git push (pid ${record.pid}) on ${record.hostname} has stopped, ${removeHint}`,
    );
  }

  const liveness = getProcessLiveness(record);
  if (liveness === "dead") {
    await rm(recordPath, { force: true });
    return;
  }
  throw createPushInProgressError(
    "A release push started by an earlier run is still running",
    liveness === "alive"
      ? `Wait for git push (pid ${record.pid}) to finish, then run this command again`
      : `Cannot tell whether git push (pid ${record.pid}) is still running; once it has stopped, ${removeHint}`,
  );
}

async function readPushRecord(recordPath: string): Promise<PushRecord | "malformed" | null> {
  let content: string;
  try {
    content = await readFile(recordPath, "utf-8");
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return null;
    throw new Error(`Failed to read the release push record at ${recordPath}: ${errorMessage(error)}`, {
      cause: error,
    });
  }
  return attempt(() => pushRecordSchema(JSON.parse(content))) ?? "malformed";
}

function createPushInProgressError(message: string, hint: string): Exit {
  return new Exit(message, hint, 1, { tag: RELEASE_IN_PROGRESS });
}

async function releaseOrWarn(lock: LedgerWriteLock): Promise<void> {
  try {
    await releaseFileLock(lock);
  } catch (error) {
    log.warn(`Could not release the release run lock at ${lock.lockPath}: ${errorMessage(error)}`);
  }
}
