import { afterEach, describe, expect, mock, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as processes from "../src/providers/processes";
import { abandonedHolder, breakStaleLock, RUNNER_LOCK_FILE, withRunnerLock } from "../src/providers/runner-lock";
import { crashedBreaker, type StalledBreaker, stalledBreaker } from "./helpers/breaker";

const LOCK_CONTENDERS = 8;
const HOLD_MS = 5;
const LONG_HOLD_MS = 400;
const DELAY_MS = 150;
const READS_BEFORE_REMOVAL = 6;
const WAIT_POLL_MS = 5;
const LOCKED_TEST_TIMEOUT_MS = 40_000;
const RUNNER_ID = "runner-1";
const BREAKER_STALL_MS = 600;
const MOST_SNAPSHOTS = 2;
const SLOW_LISTING_MS = 2_500;

const original = { ...fs };
const originalProcesses = { ...processes };
const roots: string[] = [];
const breakers: StalledBreaker[] = [];

afterEach(() => {
  mock.module("node:fs/promises", () => original);
  mock.module("../src/providers/processes", () => originalProcesses);
  for (const breaker of breakers.splice(0)) breaker.kill();
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function lockDirectory(): string {
  const root = mkdtempSync(join(tmpdir(), "hydra-lock-"));
  roots.push(root);
  return root;
}

async function exitedPid(): Promise<number> {
  const gone = spawn("true", [], { stdio: "ignore" });
  await new Promise((resolve) => gone.once("exit", resolve));
  return gone.pid as number;
}

async function waitFor(ready: () => boolean): Promise<void> {
  while (!ready()) await Bun.sleep(WAIT_POLL_MS);
}

function occupancy() {
  const inside = { most: 0, now: 0, runs: 0 };
  const hold = (ms: number) => async () => {
    inside.now++;
    inside.runs++;
    inside.most = Math.max(inside.most, inside.now);
    await Bun.sleep(ms);
    inside.now--;
  };
  return { hold, inside };
}

describe("the runner lock", () => {
  test("lets one holder in at a time, also when every contender finds an abandoned lock", async () => {
    const root = lockDirectory();
    writeFileSync(join(root, RUNNER_LOCK_FILE), `${await exitedPid()}\nabandoned\n`);
    const { hold, inside } = occupancy();

    await Promise.all(Array.from({ length: LOCK_CONTENDERS }, () => withRunnerLock(RUNNER_ID, root, hold(HOLD_MS))));

    expect(inside).toEqual({ most: 1, now: 0, runs: LOCK_CONTENDERS });
    expect(readdirSync(root)).toEqual([]);
  });

  test("passes the guard of a breaker that died while breaking an abandoned lock", async () => {
    const root = lockDirectory();
    writeFileSync(join(root, RUNNER_LOCK_FILE), `${await exitedPid()}\nabandoned\n`);
    await crashedBreaker("runner", root);
    expect(readdirSync(root)).toHaveLength(2);

    const held = await withRunnerLock(RUNNER_ID, root, async () => readdirSync(root));

    expect(held).toEqual([RUNNER_LOCK_FILE]);
    expect(readdirSync(root)).toEqual([]);
  });

  test(
    "gives up with RunnerLocked while a live breaker keeps the guard of an abandoned lock, however long it takes",
    async () => {
      const root = lockDirectory();
      const lock = join(root, RUNNER_LOCK_FILE);
      const abandoned = `${await exitedPid()}\nabandoned\n`;
      writeFileSync(lock, abandoned);
      breakers.push(await stalledBreaker("runner", root));

      const failure = await withRunnerLock(RUNNER_ID, root, async () => "held").catch((error: unknown) => error);

      expect(failure).toMatchObject({ _tag: "RunnerLocked" });
      expect(readFileSync(lock, "utf8")).toBe(abandoned);
    },
    LOCKED_TEST_TIMEOUT_MS,
  );

  test("leaves alone a lock that replaced the one it judged abandoned before it took the guard", async () => {
    const root = lockDirectory();
    const lock = join(root, RUNNER_LOCK_FILE);
    writeFileSync(lock, `${await exitedPid()}\nabandoned\n`);
    const replacement = `${await exitedPid()}\nreplacement\n`;
    let judged = 0;
    const alwaysStale = async () => {
      if (++judged === 1) {
        rmSync(lock);
        writeFileSync(lock, replacement);
      }
      return true;
    };

    expect(await breakStaleLock(lock, alwaysStale)).toBe(true);

    expect(readFileSync(lock, "utf8")).toBe(replacement);
    expect(readdirSync(root)).toEqual([RUNNER_LOCK_FILE]);
  });

  test("releases its guard when removing the abandoned lock fails", async () => {
    const root = lockDirectory();
    const lock = join(root, RUNNER_LOCK_FILE);
    writeFileSync(lock, `${await exitedPid()}\nabandoned\n`);
    mock.module("node:fs/promises", () => ({
      ...original,
      unlink: async (path: string) => {
        if (path === lock) throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
        return original.unlink(path);
      },
    }));
    const stale = async () => true;

    const failure = await breakStaleLock(lock, stale).catch((error: unknown) => error);
    mock.module("node:fs/promises", () => original);

    expect(failure).toMatchObject({ code: "EACCES" });
    expect(readdirSync(root)).toEqual([RUNNER_LOCK_FILE]);
    expect(await breakStaleLock(lock, stale)).toBe(true);
    expect(readdirSync(root)).toEqual([]);
  });

  test("lists the host's processes at most once for a guard it waits behind", async () => {
    const root = lockDirectory();
    writeFileSync(join(root, RUNNER_LOCK_FILE), `${await exitedPid()}\nabandoned\n`);
    const breaker = await stalledBreaker("runner", root);
    breakers.push(breaker);
    let snapshots = 0;
    mock.module("../src/providers/processes", () => ({
      ...originalProcesses,
      processSnapshot: async () => {
        snapshots++;
        return originalProcesses.processSnapshot();
      },
    }));
    setTimeout(() => breaker.kill(), BREAKER_STALL_MS);

    const held = await withRunnerLock(RUNNER_ID, root, async () => "held");

    expect(held).toBe("held");
    expect(snapshots).toBeGreaterThan(0);
    expect(snapshots).toBeLessThanOrEqual(MOST_SNAPSHOTS);
  });

  test("keeps the lock of a holder that just started when listing the host's processes is slow", async () => {
    const root = lockDirectory();
    const lock = join(root, RUNNER_LOCK_FILE);
    const holder = spawn("sleep", ["30"], { stdio: "ignore" });
    try {
      writeFileSync(lock, `${holder.pid}\nfresh\n`);
      mock.module("../src/providers/processes", () => ({
        ...originalProcesses,
        processSnapshot: async () => {
          const listed = await originalProcesses.processSnapshot();
          await Bun.sleep(SLOW_LISTING_MS);
          return listed;
        },
      }));

      expect(await breakStaleLock(lock, abandonedHolder())).toBe(false);
      expect(readFileSync(lock, "utf8")).toBe(`${holder.pid}\nfresh\n`);
    } finally {
      holder.kill("SIGKILL");
    }
  });

  test("keeps one holder when a waiter acts late on a lock and a guard it judged abandoned after two crashes", async () => {
    const root = lockDirectory();
    const lock = join(root, RUNNER_LOCK_FILE);
    const abandoned = `${await exitedPid()}\nabandoned\n`;
    writeFileSync(lock, abandoned);
    await crashedBreaker("runner", root);
    const isGuard = (path: string) => path.startsWith(`${lock}.break`) && !path.includes(`.${process.pid}.`);
    const counts = { guardRemovals: 0, lockRemovals: 0, readsOfAbandoned: 0 };
    mock.module("node:fs/promises", () => ({
      ...original,
      readFile: async (path: string, encoding: BufferEncoding) => {
        const text = await original.readFile(path, encoding);
        if (path === lock && text === abandoned) counts.readsOfAbandoned++;
        return text;
      },
      unlink: async (path: string) => {
        if (isGuard(path) && ++counts.guardRemovals === 2) await Bun.sleep(DELAY_MS);
        if (path === lock) {
          const removal = ++counts.lockRemovals;
          if (removal === 1) await waitFor(() => counts.readsOfAbandoned >= READS_BEFORE_REMOVAL);
          if (removal === 2) await Bun.sleep(DELAY_MS);
        }
        return original.unlink(path);
      },
    }));
    const { hold, inside } = occupancy();

    await Promise.all([
      withRunnerLock(RUNNER_ID, root, hold(LONG_HOLD_MS)),
      withRunnerLock(RUNNER_ID, root, hold(LONG_HOLD_MS)),
    ]);

    expect(inside).toEqual({ most: 1, now: 0, runs: 2 });
    expect(readdirSync(root)).toEqual([]);
  });
});
