import fs from "node:fs";

const LOCK_SUFFIX = ".lock";
const BREAK_SUFFIX = ".break";
const POLL_INTERVAL_MS = 10;
const WAIT_TIMEOUT_MS = 10_000;
const STALE_AFTER_MS = 5_000;

export function withFileLock<T>(path: string, action: () => T): T {
  const lockPath = `${path}${LOCK_SUFFIX}`;
  const token = crypto.randomUUID();
  acquire(lockPath, token);
  try {
    return action();
  } finally {
    release(lockPath, token);
  }
}

function acquire(lockPath: string, token: string): void {
  const deadline = Date.now() + WAIT_TIMEOUT_MS;
  while (!tryCreate(lockPath, token)) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${lockPath}, which another process holds`);
    if (isStale(lockPath)) breakStale(lockPath, token);
    else Bun.sleepSync(POLL_INTERVAL_MS);
  }
}

function release(lockPath: string, token: string): void {
  if (readIfPresent(lockPath) === token) fs.rmSync(lockPath, { force: true });
}

function breakStale(lockPath: string, token: string): void {
  const breakPath = `${lockPath}${BREAK_SUFFIX}`;
  if (!tryCreate(breakPath, token)) {
    if (isStale(breakPath)) fs.rmSync(breakPath, { force: true });
    else Bun.sleepSync(POLL_INTERVAL_MS);
    return;
  }
  try {
    if (isStale(lockPath)) fs.rmSync(lockPath, { force: true });
  } finally {
    release(breakPath, token);
  }
}

function tryCreate(path: string, token: string): boolean {
  try {
    fs.writeFileSync(path, token, { flag: "wx" });
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    throw error;
  }
}

function isStale(path: string): boolean {
  const modified = fs.statSync(path, { throwIfNoEntry: false })?.mtimeMs;
  return modified !== undefined && Date.now() - modified > STALE_AFTER_MS;
}

function readIfPresent(path: string): string | undefined {
  try {
    return fs.readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === "ENOENT") return undefined;
    throw error;
  }
}

function errorCode(error: unknown): unknown {
  return error instanceof Error ? Reflect.get(error, "code") : undefined;
}
