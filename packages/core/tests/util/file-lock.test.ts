import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { acquireLockFile, type LockHolder, withFileLock } from "../../src/util/file-lock";
import { tempDirectoryFactory } from "../../testing";

const CONFIG_WRITER = `${import.meta.dir}/../fixtures/config-writer.ts`;
const LOCK_HOLDER = `${import.meta.dir}/../fixtures/lock-holder.ts`;
const LONG_AGO = new Date(0);
const WRITER_START_MS = 400;
const SETTLE_MS = 1_000;
const REACH_TIMEOUT_MS = 15_000;
const POLL_MS = 10;
const GUARD_MARK = ".break";
const SHORT_TIMEOUT_MS = 2_000;
const REUSED_HOLDER = "reused";
const tempDirectory = tempDirectoryFactory("core-lock-");
const started: Subprocess[] = [];

afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
});

function fixture() {
  const directory = tempDirectory();
  const control = join(directory, "control");
  mkdirSync(control);
  const path = join(directory, "config.json");
  return { control, directory, lock: `${path}.lock`, path };
}

function holder(path: string, control: string, name: string, pauses: string): Subprocess {
  const child = Bun.spawn([process.execPath, LOCK_HOLDER, path, control, name, pauses], { stderr: "inherit" });
  started.push(child);
  return child;
}

async function reached(control: string, marker: string, timeoutMs = REACH_TIMEOUT_MS): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (!existsSync(join(control, marker))) {
    if (Date.now() > deadline) return false;
    await Bun.sleep(POLL_MS);
  }
  return true;
}

async function mustReach(control: string, marker: string): Promise<void> {
  expect({ marker, reached: await reached(control, marker) }).toEqual({ marker, reached: true });
}

function signal(control: string, marker: string): void {
  writeFileSync(join(control, marker), "");
}

async function releaseInTurn(control: string, names: readonly string[]): Promise<void> {
  const waiting = new Set(names);
  const deadline = Date.now() + REACH_TIMEOUT_MS;
  while (waiting.size > 0 && Date.now() < deadline) {
    const inside = [...waiting].find((name) => existsSync(join(control, `${name}.in`)));
    if (inside === undefined) await Bun.sleep(POLL_MS);
    else {
      signal(control, `${inside}.release`);
      waiting.delete(inside);
    }
  }
  expect([...waiting]).toEqual([]);
}

function staleLock(lock: string): void {
  writeFileSync(lock, "dead");
  utimesSync(lock, LONG_AGO, LONG_AGO);
}

async function crashWhileBreaking(path: string, control: string, directory: string): Promise<void> {
  const crashed = holder(path, control, "crashed", "remove");
  await mustReach(control, "crashed.remove");
  crashed.kill("SIGKILL");
  await crashed.exited;
  for (const entry of guards(directory)) utimesSync(join(directory, entry), LONG_AGO, LONG_AGO);
}

function guards(directory: string): string[] {
  return readdirSync(directory).filter((entry) => entry.includes(GUARD_MARK));
}

test("a holder that lost its lock leaves its successor's lock in place", () => {
  const { lock, path } = fixture();

  withFileLock(path, () => writeFileSync(lock, "successor"));

  expect(readFileSync(lock, "utf8")).toBe("successor");
});

test("two processes that judged a dead guard stale never hold the lock at once", async () => {
  const { control, directory, lock, path } = fixture();
  staleLock(lock);
  await crashWhileBreaking(path, control, directory);

  const first = holder(path, control, "first", "guard,remove");
  await mustReach(control, "first.guard");
  const second = holder(path, control, "second", "guard");
  await mustReach(control, "second.guard");
  signal(control, "first.guard.go");
  await mustReach(control, "first.remove");
  signal(control, "second.guard.go");
  const secondEnteredEarly = await reached(control, "second.in", SETTLE_MS);
  signal(control, "first.remove.go");
  if (secondEnteredEarly) await reached(control, "first.in");
  await releaseInTurn(control, ["first", "second"]);

  expect(await first.exited).toBe(0);
  expect(await second.exited).toBe(0);
  expect(existsSync(join(control, "overlap")) ? readFileSync(join(control, "overlap"), "utf8") : null).toBeNull();
});

test("waits while a live process holds the guard of a stale lock", async () => {
  const { control, lock, path } = fixture();
  staleLock(lock);
  const breaker = holder(path, control, "breaker", "remove");
  await mustReach(control, "breaker.remove");

  const writer = Bun.spawn([process.execPath, CONFIG_WRITER, path, "w", "1"], { stderr: "pipe" });
  started.push(writer);
  await Bun.sleep(WRITER_START_MS);
  expect(existsSync(path)).toBe(false);
  expect(readFileSync(lock, "utf8")).toBe("dead");

  signal(control, "breaker.remove.go");
  signal(control, "breaker.release");
  expect(await breaker.exited).toBe(0);
  expect(await writer.exited).toBe(0);
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ "w-0": 0 });
});

test("takes over past the guard of a process that died while breaking the lock and removes it", async () => {
  const { control, directory, lock, path } = fixture();
  staleLock(lock);
  await crashWhileBreaking(path, control, directory);
  expect(guards(directory)).toHaveLength(1);

  const result = withFileLock(path, () => readFileSync(lock, "utf8"));

  expect(result).not.toBe("dead");
  expect(guards(directory)).toEqual([]);
  expect(existsSync(lock)).toBe(false);
});

test("a later takeover removes the guards of a process that died after removing the lock", async () => {
  const { control, directory, lock, path } = fixture();
  staleLock(lock);
  const crashed = holder(path, control, "crashed", "cleanup");
  await mustReach(control, "crashed.cleanup");
  crashed.kill("SIGKILL");
  await crashed.exited;
  expect({ guards: guards(directory).length, lock: existsSync(lock) }).toEqual({ guards: 1, lock: false });
  staleLock(lock);

  withFileLock(path, () => undefined);

  expect({ guards: guards(directory), lock: existsSync(lock) }).toEqual({ guards: [], lock: false });
});

test("a waiter that found the lock it judged stale alive again releases its guard and takes the lock once it is stale", () => {
  const { directory, lock } = fixture();
  writeFileSync(lock, REUSED_HOLDER);
  const verdicts = [true, false];
  const isStale = (holder: LockHolder): boolean => holder.content === REUSED_HOLDER && (verdicts.shift() ?? true);

  const taken = acquireLockFile(lock, { isStale, owner: "waiter", pollMs: POLL_MS, timeoutMs: SHORT_TIMEOUT_MS });

  expect({ content: readFileSync(lock, "utf8"), guards: guards(directory), taken }).toEqual({
    content: "waiter",
    guards: [],
    taken: true,
  });
});
