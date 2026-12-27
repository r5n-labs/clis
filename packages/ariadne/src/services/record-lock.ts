import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { acquireLockFile, Exit, errorMessage, type LockHolder, releaseLockFile } from "@r5n/cli-core";
import { processAlive, stableStartToken } from "./process-identity";

export type LockRefusals = { held: () => Exit; unusable: (cause: string) => Exit };

const NOW_MS = 0;
const POLL_MS = 20;
const TIMEOUT_MS = 10_000;
const UNWRITTEN_GRACE_MS = 1000;
const DECIMAL_RADIX = 10;
const LINE_BREAK = "\n";
const START_RECHECK_MS = 1000;

let ownOwner: string | null = null;
let confirmedHolder: { readonly content: string; readonly at: number } | null = null;

export function withRecordLock<T>(path: string, id: string, use: () => T): T {
  return withLock(path, `task "${id}"`, use);
}

export function withLock<T>(path: string, subject: string, use: () => T): T {
  const owner = acquire(path, subject);
  try {
    return use();
  } finally {
    releaseLockFile(path, owner);
  }
}

export async function withLockWhile<T>(path: string, subject: string, use: () => Promise<T>): Promise<T> {
  const owner = acquire(path, subject);
  try {
    return await use();
  } finally {
    releaseLockFile(path, owner);
  }
}

export async function withLockNow<T>(path: string, use: () => Promise<T>, refusals: LockRefusals): Promise<T> {
  const owner = acquireNow(path, refusals);
  try {
    return await use();
  } finally {
    releaseLockFile(path, owner);
  }
}

function acquireNow(path: string, { held, unusable }: LockRefusals): string {
  const owner = currentOwner();
  if (tookNow(path, owner, unusable)) return owner;
  throw held();
}

function tookNow(path: string, owner: string, unusable: LockRefusals["unusable"]): boolean {
  try {
    mkdirSync(dirname(path), { recursive: true });
    return acquireLockFile(path, { isStale: stale, owner, pollMs: POLL_MS, timeoutMs: NOW_MS });
  } catch (error) {
    throw unusable(errorMessage(error));
  }
}

function acquire(path: string, subject: string): string {
  mkdirSync(dirname(path), { recursive: true });
  const owner = currentOwner();
  if (acquireLockFile(path, { isStale: stale, owner, pollMs: POLL_MS, timeoutMs: TIMEOUT_MS })) return owner;
  throw new Exit(
    `Another ari process is still changing ${subject}`,
    `Run the command again once it finishes; if no ari process is running, delete ${path}`,
  );
}

function currentOwner(): string {
  if (ownOwner !== null) return ownOwner;
  const start = stableStartToken(process.pid);
  ownOwner = start === null ? `${process.pid}` : `${process.pid}${LINE_BREAK}${start}`;
  return ownOwner;
}

function stale(holder: LockHolder): boolean {
  const pid = Number.parseInt(holder.content, DECIMAL_RADIX);
  if (Number.isNaN(pid)) return Date.now() - holder.modifiedMs > UNWRITTEN_GRACE_MS;
  if (!processAlive(pid)) return true;
  const recorded = recordedStart(holder.content);
  if (recorded === null || recentlyConfirmed(holder.content)) return false;
  const current = stableStartToken(pid);
  if (current === null || current === recorded) {
    confirmedHolder = { at: Date.now(), content: holder.content };
    return false;
  }
  return true;
}

function recentlyConfirmed(content: string): boolean {
  return (
    confirmedHolder !== null &&
    confirmedHolder.content === content &&
    Date.now() - confirmedHolder.at < START_RECHECK_MS
  );
}

function recordedStart(content: string): string | null {
  const lineEnd = content.indexOf(LINE_BREAK);
  if (lineEnd < 0) return null;
  const start = content.slice(lineEnd + LINE_BREAK.length);
  return start.length === 0 ? null : start;
}
