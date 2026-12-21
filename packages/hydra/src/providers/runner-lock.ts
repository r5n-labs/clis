import { createHash, randomUUID } from "node:crypto";
import { link, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { attemptAsync, Exit, hasErrorCode } from "@r5n/cli-core";
import { pidAnswers, processSnapshot, startedAfter, validPid } from "./processes";

export type LockHolder = { readonly content: string; readonly modifiedMs: number };

export type StaleRule = (holder: LockHolder) => Promise<boolean>;

type LockFile = LockHolder & { readonly inode: bigint; readonly key: string; readonly modifiedNs: bigint };

type Guard = { readonly path: string; readonly token: string };

export const RUNNER_LOCK_FILE = ".hydra.lock";

const GUARD_INFIX = ".break-";
const KEY_LENGTH = 16;
const NANOSECONDS_PER_MILLISECOND = 1_000_000n;
const LOCK_TIMEOUT_MS = 15_000;
const LOCK_POLL_MS = 50;
const HOLDER_LINE = 0;

export async function createExclusive(path: string, content: string): Promise<boolean> {
  const staging = `${path}.${process.pid}.${randomUUID()}`;
  await writeFile(staging, content, { flag: "wx" });
  try {
    await link(staging, path);
    return true;
  } catch (error) {
    if (hasErrorCode(error, "EEXIST")) return false;
    throw error;
  } finally {
    await removeFile(staging);
  }
}

export async function removeIfContent(path: string, expected: string): Promise<boolean> {
  if ((await attemptAsync(() => readFile(path, "utf-8"))) !== expected) return false;
  await removeFile(path);
  return true;
}

export async function breakStaleLock(
  path: string,
  isStale: StaleRule,
  isGuardStale: StaleRule = abandonedHolder(),
): Promise<boolean> {
  const judged = await inspect(path);
  if (judged === undefined || !(await isStale(judged))) return false;
  const passed: LockFile[] = [];
  const guard = await takeGuard(path, judged.key, passed, isGuardStale);
  if (guard === undefined) return false;
  try {
    const current = await inspect(path);
    const unchanged = current !== undefined && sameFile(current, judged);
    if (unchanged && !(await isStale(current))) return false;
    if (unchanged) await removeFile(path);
  } finally {
    await removeIfContent(guard.path, guard.token);
  }
  for (const [generation, dead] of passed.entries()) await removeIfSame(guardPath(path, judged.key, generation), dead);
  return true;
}

export function abandonedHolder(): StaleRule {
  const recycled = new Map<string, boolean>();
  return async ({ content, modifiedMs }) => {
    const holder = validPid(Number(content.split("\n")[HOLDER_LINE]));
    if (holder === undefined || !pidAnswers(holder)) return true;
    const known = `${modifiedMs}\n${content}`;
    if (!recycled.has(known)) recycled.set(known, await startedAfterWrite(holder, modifiedMs));
    return recycled.get(known) === true;
  };
}

export async function withRunnerLock<T>(id: string, directory: string, run: () => Promise<T>): Promise<T> {
  const release = await acquireRunnerLock(id, directory);
  try {
    return await run();
  } finally {
    await release();
  }
}

async function acquireRunnerLock(id: string, directory: string): Promise<() => Promise<void>> {
  const path = join(directory, RUNNER_LOCK_FILE);
  const token = holderToken();
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  const abandoned = abandonedHolder();
  while (true) {
    if (await createExclusive(path, token)) return async () => void (await removeIfContent(path, token));
    if (await breakStaleLock(path, abandoned, abandoned)) continue;
    if (Date.now() >= deadline) {
      throw new Exit(
        `Another Hydra process holds the lock of runner ${id} (${path})`,
        "Retry once it finishes; delete the lock file only when no Hydra command or supervisor is running",
        undefined,
        { tag: "RunnerLocked" },
      );
    }
    await Bun.sleep(LOCK_POLL_MS);
  }
}

async function takeGuard(
  path: string,
  key: string,
  passed: LockFile[],
  isGuardStale: StaleRule,
): Promise<Guard | undefined> {
  const token = holderToken();
  for (let generation = 0; ; generation++) {
    const guard = guardPath(path, key, generation);
    if (await createExclusive(guard, token)) return { path: guard, token };
    const holder = await inspect(guard);
    if (holder === undefined || !(await isGuardStale(holder))) return undefined;
    passed.push(holder);
  }
}

function guardPath(path: string, key: string, generation: number): string {
  return `${path}${GUARD_INFIX}${key}-${generation}`;
}

async function inspect(path: string): Promise<LockFile | undefined> {
  const before = await attemptAsync(() => stat(path, { bigint: true }));
  if (before === undefined) return undefined;
  const content = await attemptAsync(() => readFile(path, "utf-8"));
  const after = await attemptAsync(() => stat(path, { bigint: true }));
  if (content === undefined || after === undefined) return undefined;
  if (before.ino !== after.ino || before.mtimeNs !== after.mtimeNs) return undefined;
  const key = createHash("sha256")
    .update(`${after.ino}:${after.mtimeNs}:${content}`)
    .digest("hex")
    .slice(0, KEY_LENGTH);
  const modifiedMs = Number(after.mtimeNs / NANOSECONDS_PER_MILLISECOND);
  return { content, inode: after.ino, key, modifiedMs, modifiedNs: after.mtimeNs };
}

function sameFile(left: LockFile, right: LockFile): boolean {
  return left.inode === right.inode && left.modifiedNs === right.modifiedNs && left.content === right.content;
}

async function removeIfSame(path: string, expected: LockFile): Promise<void> {
  const current = await inspect(path);
  if (current !== undefined && sameFile(current, expected)) await removeFile(path);
}

function holderToken(): string {
  return `${process.pid}\n${randomUUID()}\n`;
}

async function startedAfterWrite(holder: number, writtenMs: number): Promise<boolean> {
  const listedFrom = Date.now();
  const process = (await processSnapshot()).find((candidate) => candidate.pid === holder);
  return process !== undefined && startedAfter(process, writtenMs, listedFrom);
}

async function removeFile(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (error) {
    if (!hasErrorCode(error, "ENOENT")) throw error;
  }
}
