import { randomUUID } from "node:crypto";
import { constants as FS_CONSTANTS, readFileSync } from "node:fs";
import { link, lstat, open, readFile, rename, rm, unlink } from "node:fs/promises";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { attempt, attemptAsync, errorMessage, hasErrorCode } from "@r5n/cli-core";
import type { LedgerWriteLock, LockSubject, StaleWriteLock, WriteLockMetadata } from "./types";
import {
  isCanonicalTimestamp,
  LockHeldError,
  PROC_STAT_START_TIME_INDEX,
  PROCESS_IDENTITY_PATTERN,
  ReleaseLedgerError,
  WRITE_LOCK_ACQUIRE_ATTEMPTS,
  WRITE_LOCK_OWNER_ID_PATTERN,
  WRITE_LOCK_SCHEMA_VERSION,
} from "./types";

const LEDGER_WRITE_LOCK_FILE = ".write.lock";
const LEDGER_WRITE_LOCK: LockSubject = {
  heldBy: "Release ledger is locked by another process",
  name: "release ledger lock",
};

export async function acquireLedgerWriteLock(directory: string): Promise<LedgerWriteLock> {
  return acquireFileLock(join(directory, LEDGER_WRITE_LOCK_FILE), LEDGER_WRITE_LOCK);
}

export async function releaseLedgerWriteLock(lock: LedgerWriteLock): Promise<void> {
  await releaseFileLock(lock);
}

export async function acquireFileLock(lockPath: string, subject: LockSubject): Promise<LedgerWriteLock> {
  const directory = dirname(lockPath);

  for (let attempt = 0; attempt < WRITE_LOCK_ACQUIRE_ATTEMPTS; attempt += 1) {
    const processStartedAt = getOwnProcessStartedAt();
    if (!processStartedAt) {
      throw new ReleaseLedgerError(`Failed to identify the ${subject.name} owner process`);
    }
    const metadata: WriteLockMetadata = {
      acquiredAt: new Date().toISOString(),
      hostname: hostname(),
      ownerId: randomUUID(),
      pid: process.pid,
      processStartedAt,
      schemaVersion: WRITE_LOCK_SCHEMA_VERSION,
    };
    const ownerPath = getWriteLockSidecarPath(lockPath, subject, metadata.ownerId, "owner");
    await writeLockOwner(ownerPath, subject, metadata);

    try {
      await link(ownerPath, lockPath);
    } catch (error) {
      await rm(ownerPath, { force: true });
      if (!hasErrorCode(error, "EEXIST")) {
        throw new ReleaseLedgerError(`Failed to acquire ${subject.name} at ${lockPath}: ${errorMessage(error)}`);
      }
      const stale = await inspectStaleWriteLock(lockPath, subject);
      if (!stale) continue;
      await recoverStaleWriteLock(stale, subject);
      continue;
    }

    const lock = { lockPath, metadata, ownerPath, subject };
    try {
      await syncPath(directory);
      return lock;
    } catch (error) {
      try {
        await releaseFileLock(lock);
      } catch (releaseError) {
        throw new AggregateError([error, releaseError], `Failed to durably acquire ${subject.name} at ${lockPath}`);
      }
      throw new ReleaseLedgerError(`Failed to durably acquire ${subject.name} at ${lockPath}: ${errorMessage(error)}`);
    }
  }

  throw new LockHeldError(`${subject.heldBy} at ${lockPath}: lock changed during acquisition`);
}

async function writeLockOwner(ownerPath: string, subject: LockSubject, metadata: WriteLockMetadata): Promise<void> {
  let handle: Awaited<ReturnType<typeof open>> | undefined;

  try {
    handle = await open(ownerPath, "wx", 0o600);
    await handle.writeFile(`${JSON.stringify(metadata)}\n`, "utf-8");
    await handle.sync();
  } catch (error) {
    await rm(ownerPath, { force: true });
    throw new ReleaseLedgerError(`Failed to create ${subject.name} owner: ${errorMessage(error)}`);
  } finally {
    await handle?.close();
  }
  await syncPath(dirname(ownerPath));
}

async function inspectStaleWriteLock(lockPath: string, subject: LockSubject): Promise<StaleWriteLock | null> {
  let lockStat: Awaited<ReturnType<typeof lstat>>;
  let lockContent: string;
  let lockHandle: Awaited<ReturnType<typeof open>> | undefined;
  try {
    lockHandle = await open(lockPath, FS_CONSTANTS.O_RDONLY | FS_CONSTANTS.O_NOFOLLOW);
    lockStat = await lockHandle.stat();
    lockContent = await lockHandle.readFile("utf-8");
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return null;
    throw new ReleaseLedgerError(`Failed to inspect ${subject.name} at ${lockPath}: ${errorMessage(error)}`);
  } finally {
    await lockHandle?.close();
  }

  if (!lockStat.isFile()) {
    throw new LockHeldError(`${subject.heldBy} at ${lockPath}: lock owner is unknown`);
  }

  const metadata = attempt(() => parseWriteLockMetadata(JSON.parse(lockContent)));
  if (!metadata) return await failLocked(lockPath, subject, lockStat, "lock metadata is malformed");
  const ownerPath = getWriteLockSidecarPath(lockPath, subject, metadata.ownerId, "owner");
  const claimPath = getWriteLockSidecarPath(lockPath, subject, metadata.ownerId, "claim");
  let ownerStat: Awaited<ReturnType<typeof lstat>>;
  try {
    ownerStat = await lstat(ownerPath);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      try {
        await lstat(claimPath);
      } catch (claimError) {
        if (hasErrorCode(claimError, "ENOENT")) {
          return await failLocked(lockPath, subject, lockStat, "stale lock ownership is incomplete");
        }
        throw new ReleaseLedgerError(`Failed to inspect ${subject.name} claim: ${errorMessage(claimError)}`);
      }
      throw new LockHeldError(
        `${subject.heldBy} at ${lockPath}: stale lock recovery is incomplete (claim ${claimPath} remains; remove both after verifying the owner process is dead)`,
      );
    }
    throw new ReleaseLedgerError(`Failed to inspect ${subject.name} owner: ${errorMessage(error)}`);
  }

  if (!ownerStat.isFile() || ownerStat.isSymbolicLink()) {
    return await failLocked(lockPath, subject, lockStat, "stale lock ownership is invalid");
  }

  const ownerMetadata = await attemptAsync(async () =>
    parseWriteLockMetadata(JSON.parse(await readFile(ownerPath, "utf-8"))),
  );
  if (!ownerMetadata || !sameWriteLockMetadata(metadata, ownerMetadata)) {
    return await failLocked(lockPath, subject, lockStat, "stale lock ownership is invalid");
  }

  if (!(await sameFileAtPath(lockPath, lockStat))) return null;

  if (!sameFileIdentity(lockStat, ownerStat)) {
    return { lockPath, lockStat, metadata, ownerPath, ownerStat };
  }
  if (metadata.hostname !== hostname()) {
    throw new LockHeldError(
      `${subject.heldBy} at ${lockPath}: lock owner is on an unknown host ${metadata.hostname} (pid ${metadata.pid})`,
    );
  }

  const liveness = getProcessLiveness(metadata);
  if (liveness === "alive") {
    throw new LockHeldError(
      `${subject.heldBy} at ${lockPath}: lock owner is still live (pid ${metadata.pid} on ${metadata.hostname})`,
    );
  }
  if (liveness === "unknown") {
    throw new LockHeldError(
      `${subject.heldBy} at ${lockPath}: lock owner liveness is unknown (pid ${metadata.pid} on ${metadata.hostname})`,
    );
  }
  return { lockPath, lockStat, metadata, ownerPath, ownerStat };
}

async function recoverStaleWriteLock(stale: StaleWriteLock, subject: LockSubject): Promise<void> {
  const claimPath = getWriteLockSidecarPath(stale.lockPath, subject, stale.metadata.ownerId, "claim");
  if (stale.ownerPath !== claimPath) {
    try {
      await rename(stale.ownerPath, claimPath);
      await syncPath(dirname(stale.lockPath));
    } catch (error) {
      if (hasErrorCode(error, "ENOENT") || hasErrorCode(error, "EEXIST")) return;
      throw new ReleaseLedgerError(`Failed to claim stale ${subject.name}: ${errorMessage(error)}`);
    }
  }

  let currentStat: Awaited<ReturnType<typeof lstat>>;
  let claimStat: Awaited<ReturnType<typeof lstat>>;
  try {
    [currentStat, claimStat] = await Promise.all([lstat(stale.lockPath), lstat(claimPath)]);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return;
    throw new ReleaseLedgerError(`Failed to verify stale ${subject.name}: ${errorMessage(error)}`);
  }

  if (!sameFileIdentity(stale.lockStat, currentStat)) return;
  if (!sameFileIdentity(stale.ownerStat, claimStat)) return;

  try {
    await unlink(stale.lockPath);
    await syncPath(dirname(stale.lockPath));
    await unlink(claimPath);
    await syncPath(dirname(stale.lockPath));
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return;
    throw new ReleaseLedgerError(`Failed to recover stale ${subject.name}: ${errorMessage(error)}`);
  }
}

export async function releaseFileLock(lock: LedgerWriteLock): Promise<void> {
  const { subject } = lock;
  let lockStat: Awaited<ReturnType<typeof lstat>>;
  let ownerStat: Awaited<ReturnType<typeof lstat>>;

  try {
    [lockStat, ownerStat] = await Promise.all([lstat(lock.lockPath), lstat(lock.ownerPath)]);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) {
      await rm(lock.ownerPath, { force: true });
      throw new ReleaseLedgerError(`Failed to release the ${subject.name}: ownership record is missing`);
    }
    throw new ReleaseLedgerError(`Failed to inspect the ${subject.name} during release: ${errorMessage(error)}`);
  }

  if (!sameFileIdentity(lockStat, ownerStat)) {
    await rm(lock.ownerPath, { force: true });
    throw new ReleaseLedgerError(`Failed to release the ${subject.name}: ownership changed`);
  }

  const currentMetadata = await attemptAsync(async () =>
    parseWriteLockMetadata(JSON.parse(await readFile(lock.lockPath, "utf-8"))),
  );
  if (currentMetadata?.ownerId !== lock.metadata.ownerId) {
    throw new ReleaseLedgerError(`Failed to release the ${subject.name}: owner identity changed`);
  }

  try {
    await unlink(lock.lockPath);
    await unlink(lock.ownerPath);
    await syncPath(dirname(lock.lockPath));
  } catch (error) {
    throw new ReleaseLedgerError(`Failed to release the ${subject.name}: ${errorMessage(error)}`);
  }
}

function parseWriteLockMetadata(value: unknown): WriteLockMetadata | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const object = value as Record<string, unknown>;
  const keys = Object.keys(object);
  if (
    keys.length !== 6 ||
    !keys.every((key) =>
      ["acquiredAt", "hostname", "ownerId", "pid", "processStartedAt", "schemaVersion"].includes(key),
    ) ||
    object.schemaVersion !== WRITE_LOCK_SCHEMA_VERSION ||
    typeof object.ownerId !== "string" ||
    !WRITE_LOCK_OWNER_ID_PATTERN.test(object.ownerId) ||
    typeof object.hostname !== "string" ||
    !object.hostname ||
    typeof object.pid !== "number" ||
    !Number.isSafeInteger(object.pid) ||
    object.pid <= 0 ||
    typeof object.processStartedAt !== "string" ||
    !PROCESS_IDENTITY_PATTERN.test(object.processStartedAt) ||
    typeof object.acquiredAt !== "string" ||
    !isCanonicalTimestamp(object.acquiredAt)
  ) {
    return null;
  }
  return {
    acquiredAt: object.acquiredAt,
    hostname: object.hostname,
    ownerId: object.ownerId,
    pid: object.pid,
    processStartedAt: object.processStartedAt,
    schemaVersion: WRITE_LOCK_SCHEMA_VERSION,
  };
}

function getWriteLockSidecarPath(
  lockPath: string,
  subject: LockSubject,
  ownerId: string,
  kind: "owner" | "claim",
): string {
  if (!WRITE_LOCK_OWNER_ID_PATTERN.test(ownerId)) {
    throw new LockHeldError(`${subject.heldBy} at ${lockPath}: lock owner identity is malformed`);
  }
  return `${lockPath}.${ownerId}.${kind}`;
}

export type ProcessIdentity = Pick<WriteLockMetadata, "pid" | "processStartedAt">;

export function getProcessLiveness(metadata: ProcessIdentity): "alive" | "dead" | "unknown" {
  try {
    process.kill(metadata.pid, 0);
  } catch (error) {
    return hasErrorCode(error, "ESRCH") ? "dead" : "unknown";
  }

  const processStartedAt = getProcessStartedAt(metadata.pid);
  if (!processStartedAt) return "unknown";
  if (processStartedAt.split(":", 1)[0] !== metadata.processStartedAt.split(":", 1)[0]) return "unknown";
  return processStartedAt === metadata.processStartedAt ? "alive" : "dead";
}

let ownProcessStartedAt: string | null = null;

function getOwnProcessStartedAt(): string | null {
  ownProcessStartedAt ??= getProcessStartedAt(process.pid);
  return ownProcessStartedAt;
}

export function getProcessStartedAt(pid: number): string | null {
  if (process.platform === "linux") {
    try {
      const bootId = readFileSync("/proc/sys/kernel/random/boot_id", "utf-8").trim();
      const stat = readFileSync(`/proc/${pid}/stat`, "utf-8");
      const commandEnd = stat.lastIndexOf(")");
      const startTime =
        commandEnd < 0
          ? undefined
          : stat
              .slice(commandEnd + 1)
              .trim()
              .split(/\s+/)[PROC_STAT_START_TIME_INDEX];
      if (bootId && startTime) return `linux:${bootId}:${startTime}`;
    } catch {}
  }

  if (process.platform === "win32") {
    try {
      const result = Bun.spawnSync({
        cmd: [
          "powershell.exe",
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().Ticks`,
        ],
        stderr: "pipe",
        stdout: "pipe",
      });
      const startedAt = result.stdout.toString().trim();
      if (result.exitCode === 0 && /^[0-9]+$/.test(startedAt)) return `windows:${startedAt}`;
    } catch {
      return null;
    }
  }

  try {
    const result = Bun.spawnSync({
      cmd: ["ps", "-o", "lstart=", "-p", String(pid)],
      env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
      stderr: "pipe",
      stdout: "pipe",
    });
    if (result.exitCode !== 0) return null;
    const startedAt = result.stdout.toString().trim().replace(/\s+/g, " ");
    return startedAt ? `ps:${startedAt}` : null;
  } catch {
    return null;
  }
}

function sameFileIdentity(
  first: Awaited<ReturnType<typeof lstat>>,
  second: Awaited<ReturnType<typeof lstat>>,
): boolean {
  return first.dev === second.dev && first.ino === second.ino;
}

async function sameFileAtPath(path: string, expected: Awaited<ReturnType<typeof lstat>>): Promise<boolean> {
  try {
    return sameFileIdentity(expected, await lstat(path));
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return false;
    throw new ReleaseLedgerError(`Failed to verify the lock at ${path}: ${errorMessage(error)}`);
  }
}

async function failLocked(
  lockPath: string,
  subject: LockSubject,
  lockStat: Awaited<ReturnType<typeof lstat>>,
  detail: string,
): Promise<null> {
  if (!(await sameFileAtPath(lockPath, lockStat))) return null;
  throw new LockHeldError(`${subject.heldBy} at ${lockPath}: ${detail}`);
}

function sameWriteLockMetadata(first: WriteLockMetadata, second: WriteLockMetadata): boolean {
  return (Object.keys(first) as (keyof WriteLockMetadata)[]).every((key) => first[key] === second[key]);
}

export async function syncPath(path: string): Promise<void> {
  const handle = await open(path, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
