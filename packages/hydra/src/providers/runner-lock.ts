import { randomUUID } from "node:crypto";
import { link, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { attemptAsync, Exit, hasErrorCode } from "@r5n/cli-core";
import { pidAnswers, processSnapshot, startedAfter, validPid } from "./processes";

export const RUNNER_LOCK_FILE = ".hydra.lock";

const BREAK_SUFFIX = ".break";
const LOCK_TIMEOUT_MS = 15_000;
const LOCK_POLL_MS = 50;
const ABANDONED_BREAK_MS = 10_000;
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

export async function readText(path: string): Promise<string | undefined> {
  return attemptAsync(() => readFile(path, "utf-8"));
}

export async function removeIfContent(path: string, expected: string): Promise<boolean> {
  if ((await readText(path)) !== expected) return false;
  await removeFile(path);
  return true;
}

export async function breakAbandoned(path: string, abandoned: string): Promise<boolean> {
  const guard = `${path}${BREAK_SUFFIX}`;
  if (!(await createExclusive(guard, holderToken()))) {
    await breakAbandonedGuard(guard);
    return false;
  }
  try {
    await removeIfContent(path, abandoned);
    return true;
  } finally {
    await removeFile(guard);
  }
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
  const recycled = new Map<string, boolean>();
  while (true) {
    if (await createExclusive(path, token)) return async () => void (await removeIfContent(path, token));
    const held = await readText(path);
    if (held !== undefined && (await abandoned(path, held, recycled)) && (await breakAbandoned(path, held))) continue;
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

async function breakAbandonedGuard(guard: string): Promise<void> {
  const held = await readText(guard);
  if (held === undefined) return;
  const written = await attemptAsync(async () => (await stat(guard)).mtimeMs);
  const expired = written !== undefined && Date.now() - written > ABANDONED_BREAK_MS;
  const holder = holderPid(held);
  if (expired || holder === undefined || !pidAnswers(holder)) await removeIfContent(guard, held);
}

function holderToken(): string {
  return `${process.pid}\n${randomUUID()}\n`;
}

function holderPid(held: string): number | undefined {
  return validPid(Number(held.split("\n")[HOLDER_LINE]));
}

async function abandoned(path: string, held: string, recycled: Map<string, boolean>): Promise<boolean> {
  const holder = holderPid(held);
  if (holder === undefined || !pidAnswers(holder)) return true;
  if (!recycled.has(held)) recycled.set(held, await startedAfterLock(path, holder));
  return recycled.get(held) === true;
}

async function startedAfterLock(path: string, holder: number): Promise<boolean> {
  const written = await attemptAsync(async () => (await stat(path)).mtimeMs);
  const process = (await processSnapshot()).find((candidate) => candidate.pid === holder);
  return written !== undefined && process !== undefined && startedAfter(process, written);
}

async function removeFile(path: string): Promise<void> {
  try {
    await unlink(path);
  } catch (error) {
    if (!hasErrorCode(error, "ENOENT")) throw error;
  }
}
