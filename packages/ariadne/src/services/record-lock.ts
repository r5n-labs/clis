import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Exit, errorCode } from "@r5n/cli-core";

const ALREADY_EXISTS = "EEXIST";
const NOT_FOUND = "ENOENT";
const NO_SUCH_PROCESS = "ESRCH";
const BREAK_EXTENSION = ".break";
const POLL_MS = 20;
const TIMEOUT_MS = 10_000;
const UNWRITTEN_GRACE_MS = 1000;
const DECIMAL_RADIX = 10;
const LIVENESS_SIGNAL = 0;

export function withRecordLock<T>(path: string, id: string, use: () => T): T {
  return withLock(path, `task "${id}"`, use);
}

export function withLock<T>(path: string, subject: string, use: () => T): T {
  acquire(path, subject);
  try {
    return use();
  } finally {
    rmSync(path, { force: true });
  }
}

export async function withLockWhile<T>(path: string, subject: string, use: () => Promise<T>): Promise<T> {
  acquire(path, subject);
  try {
    return await use();
  } finally {
    rmSync(path, { force: true });
  }
}

function acquire(path: string, subject: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const deadline = Date.now() + TIMEOUT_MS;
  while (!create(path)) {
    if (stale(path)) breakStale(path);
    if (Date.now() >= deadline) {
      throw new Exit(
        `Another ari process is still changing ${subject}`,
        `Run the command again once it finishes; if no ari process is running, delete ${path}`,
      );
    }
    Bun.sleepSync(POLL_MS);
  }
}

function breakStale(path: string): void {
  const guard = `${path}${BREAK_EXTENSION}`;
  if (!create(guard)) {
    if (stale(guard)) rmSync(guard, { force: true });
    return;
  }
  try {
    if (stale(path)) rmSync(path, { force: true });
  } finally {
    rmSync(guard, { force: true });
  }
}

function create(path: string): boolean {
  try {
    writeFileSync(path, `${process.pid}`, { flag: "wx" });
    return true;
  } catch (error) {
    if (errorCode(error) === ALREADY_EXISTS) return false;
    throw error;
  }
}

function stale(path: string): boolean {
  const holder = holderOf(path);
  if (holder === null) return false;
  if (Number.isNaN(holder.pid)) return Date.now() - holder.modifiedMs > UNWRITTEN_GRACE_MS;
  return !alive(holder.pid);
}

function holderOf(path: string): { pid: number; modifiedMs: number } | null {
  try {
    const modifiedMs = statSync(path).mtimeMs;
    return { modifiedMs, pid: Number.parseInt(readFileSync(path, "utf8"), DECIMAL_RADIX) };
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    throw error;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, LIVENESS_SIGNAL);
    return true;
  } catch (error) {
    return errorCode(error) !== NO_SUCH_PROCESS;
  }
}
