import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { basename, dirname, join } from "node:path";
import { errorCode } from "./errors";
import { readTextIfPresentSync } from "./read-text";

export type LockHolder = { readonly content: string; readonly modifiedMs: number };

export type LockFilePolicy = {
  readonly owner: string;
  readonly isStale: (holder: LockHolder) => boolean;
  readonly isGuardStale?: (holder: LockHolder) => boolean;
  readonly pollMs: number;
  readonly timeoutMs: number;
};

type LockFile = LockHolder & { readonly inode: bigint; readonly modifiedNs: bigint; readonly key: string };

const LOCK_SUFFIX = ".lock";
const READ_ONLY = "r";
const ALREADY_EXISTS = "EEXIST";
const NOT_FOUND = "ENOENT";
const GUARD_INFIX = ".break-";
const GENERATION_SEPARATOR = "-";
const KEY_LENGTH = 16;
const NANOSECONDS_PER_MILLISECOND = 1_000_000n;
const POLL_INTERVAL_MS = 10;
const WAIT_TIMEOUT_MS = 10_000;
const STALE_AFTER_MS = 5_000;

export function withFileLock<T>(path: string, action: () => T): T {
  const lockPath = `${path}${LOCK_SUFFIX}`;
  const owner = randomUUID();
  const policy = { isStale: untouchedTooLong, owner, pollMs: POLL_INTERVAL_MS, timeoutMs: WAIT_TIMEOUT_MS };
  if (!acquireLockFile(lockPath, policy)) {
    throw new Error(`timed out waiting for ${lockPath}, which another process holds`);
  }
  try {
    return action();
  } finally {
    releaseLockFile(lockPath, owner);
  }
}

export function acquireLockFile(path: string, policy: LockFilePolicy): boolean {
  const deadline = Date.now() + policy.timeoutMs;
  while (!tryLockFile(path, policy)) {
    if (Date.now() > deadline) return false;
    Bun.sleepSync(policy.pollMs);
  }
  return true;
}

export async function acquireLockFileAsync(path: string, policy: LockFilePolicy): Promise<boolean> {
  const deadline = Date.now() + policy.timeoutMs;
  while (!tryLockFile(path, policy)) {
    if (Date.now() > deadline) return false;
    await Bun.sleep(policy.pollMs);
  }
  return true;
}

export function releaseLockFile(path: string, owner: string): void {
  if (readTextIfPresentSync(path) === owner) fs.rmSync(path, { force: true });
}

function untouchedTooLong(holder: LockHolder): boolean {
  return Date.now() - holder.modifiedMs > STALE_AFTER_MS;
}

function tryLockFile(path: string, policy: LockFilePolicy): boolean {
  if (createLockFile(path, policy.owner)) return true;
  return breakStaleLock(path, policy) && createLockFile(path, policy.owner);
}

function breakStaleLock(path: string, policy: LockFilePolicy): boolean {
  const judged = inspect(path);
  if (judged === null || !policy.isStale(judged)) return false;
  const generation = takeGuard(path, judged.key, policy);
  if (generation === null) return false;
  const current = inspect(path);
  const unchanged = current !== null && sameFile(current, judged);
  if (unchanged && !policy.isStale(current)) {
    fs.rmSync(guardPath(path, judged.key, generation), { force: true });
    return false;
  }
  if (unchanged) fs.rmSync(path, { force: true });
  for (let passed = generation; passed >= 0; passed -= 1)
    fs.rmSync(guardPath(path, judged.key, passed), { force: true });
  removeOrphanedGuards(path);
  return true;
}

function removeOrphanedGuards(path: string): void {
  const directory = dirname(path);
  const prefix = `${basename(path)}${GUARD_INFIX}`;
  const guards = fs.readdirSync(directory).filter((name) => name.startsWith(prefix));
  if (guards.length === 0) return;
  const current = inspect(path)?.key ?? null;
  for (const guard of guards) {
    const key = guard.slice(prefix.length, guard.lastIndexOf(GENERATION_SEPARATOR));
    if (key !== current) fs.rmSync(join(directory, guard), { force: true });
  }
}

function takeGuard(path: string, key: string, policy: LockFilePolicy): number | null {
  for (let generation = 0; ; generation += 1) {
    const guard = guardPath(path, key, generation);
    if (createLockFile(guard, policy.owner)) return generation;
    const holder = inspect(guard);
    if (holder === null || !(policy.isGuardStale ?? policy.isStale)(holder)) return null;
  }
}

function guardPath(path: string, key: string, generation: number): string {
  return `${path}${GUARD_INFIX}${key}-${generation}`;
}

function createLockFile(path: string, owner: string): boolean {
  try {
    fs.writeFileSync(path, owner, { flag: "wx" });
    return true;
  } catch (error) {
    if (errorCode(error) === ALREADY_EXISTS) return false;
    throw error;
  }
}

function inspect(path: string): LockFile | null {
  const descriptor = openIfPresent(path);
  if (descriptor === null) return null;
  try {
    const stats = fs.fstatSync(descriptor, { bigint: true });
    const content = fs.readFileSync(descriptor, "utf8");
    const key = createHash("sha256")
      .update(`${stats.ino}:${stats.mtimeNs}:${content}`)
      .digest("hex")
      .slice(0, KEY_LENGTH);
    const modifiedMs = Number(stats.mtimeNs / NANOSECONDS_PER_MILLISECOND);
    return { content, inode: stats.ino, key, modifiedMs, modifiedNs: stats.mtimeNs };
  } finally {
    fs.closeSync(descriptor);
  }
}

function openIfPresent(path: string): number | null {
  try {
    return fs.openSync(path, READ_ONLY);
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    throw error;
  }
}

function sameFile(left: LockFile, right: LockFile): boolean {
  return left.inode === right.inode && left.modifiedNs === right.modifiedNs && left.content === right.content;
}
