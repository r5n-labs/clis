import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Subprocess } from "bun";
import { withLock } from "../../src/services/record-lock";

const RECORD_LOCK = join(import.meta.dir, "../../src/services/record-lock.ts");
const SETTLE_MS = 1_000;
const REACH_TIMEOUT_MS = 15_000;
const POLL_MS = 10;
const GUARD_MARK = ".break";
const EARLIER_START = "Thu Jan  1 00:00:00 1970";
const DECIMAL_RADIX = 10;
const directories: string[] = [];
const started: Subprocess[] = [];

const HOLDER = `
import fs from "node:fs";
import { dirname, join } from "node:path";
import { withLock } from ${JSON.stringify(RECORD_LOCK)};

const [path = "", control = "", name = "", pauses = "", lockPid = "", guardPid = ""] = process.argv.slice(2);
const pending = new Set(pauses.split(",").filter((point) => point.length > 0));

function pause(point) {
  if (!pending.delete(point)) return;
  fs.writeFileSync(join(control, name + "." + point), "");
  while (!fs.existsSync(join(control, name + "." + point + ".go"))) Bun.sleepSync(5);
}

function holdsGuard() {
  const directory = dirname(path);
  return fs.readdirSync(directory).some((entry) =>
    entry.includes(${JSON.stringify(GUARD_MARK)}) && Number.parseInt(fs.readFileSync(join(directory, entry), "utf8"), ${DECIMAL_RADIX}) === process.pid);
}

const kill = process.kill.bind(process);
process.kill = (pid, signal) => {
  try {
    return kill(pid, signal);
  } catch (error) {
    if (signal === 0 && String(pid) === guardPid) pause("guard");
    if (signal === 0 && String(pid) === lockPid && holdsGuard()) pause("remove");
    throw error;
  }
};

withLock(path, "the test record", () => {
  const inside = fs.readdirSync(control).filter((entry) => entry.endsWith(".in"));
  if (inside.length > 0) fs.writeFileSync(join(control, "overlap"), name + " entered while " + inside.join(", ") + " held");
  fs.writeFileSync(join(control, name + ".in"), "");
  while (!fs.existsSync(join(control, name + ".release"))) Bun.sleepSync(5);
  fs.unlinkSync(join(control, name + ".in"));
});
`;

afterEach(() => {
  for (const child of started.splice(0)) child.kill("SIGKILL");
  for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ari-record-lock-"));
  directories.push(root);
  const control = join(root, "control");
  const locks = join(root, "locks");
  mkdirSync(control);
  mkdirSync(locks);
  const script = join(root, "holder.ts");
  writeFileSync(script, HOLDER);
  return { control, lock: join(locks, "task.lock"), locks, script };
}

function deadPid(): number {
  return Bun.spawnSync(["true"]).pid;
}

function holder(script: string, args: readonly string[]): Subprocess {
  const child = Bun.spawn([process.execPath, script, ...args], { stderr: "inherit" });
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

test("a process whose lock was replaced leaves the replacement in place", () => {
  const { lock } = fixture();
  const successor = `${deadPid()}`;

  withLock(lock, "the test record", () => writeFileSync(lock, successor));

  expect(readFileSync(lock, "utf8")).toBe(successor);
});

test("takes over a lock whose pid now belongs to a later process", () => {
  const { lock } = fixture();
  writeFileSync(lock, `${process.pid}\n${EARLIER_START}`);

  const held = withLock(lock, "the test record", () => readFileSync(lock, "utf8"));

  expect(Number.parseInt(held, DECIMAL_RADIX)).toBe(process.pid);
  expect(held).not.toContain(EARLIER_START);
  expect(existsSync(lock)).toBe(false);
});

test("two processes that judged a dead breaker's guard stale never hold the lock at once", async () => {
  const { control, lock, locks, script } = fixture();
  const lockPid = `${deadPid()}`;
  writeFileSync(lock, lockPid);

  const crashed = holder(script, [lock, control, "crashed", "remove", lockPid, ""]);
  await mustReach(control, "crashed.remove");
  crashed.kill("SIGKILL");
  await crashed.exited;
  const guardPid = `${crashed.pid}`;
  expect(readdirSync(locks).filter((entry) => entry.includes(GUARD_MARK))).toHaveLength(1);

  const first = holder(script, [lock, control, "first", "guard,remove", lockPid, guardPid]);
  await mustReach(control, "first.guard");
  const second = holder(script, [lock, control, "second", "guard", lockPid, guardPid]);
  await mustReach(control, "second.guard");
  signal(control, "first.guard.go");
  await mustReach(control, "first.remove");
  signal(control, "second.guard.go");
  await reached(control, "second.in", SETTLE_MS);
  signal(control, "first.remove.go");
  await reached(control, "first.in");
  signal(control, "first.release");
  signal(control, "second.release");

  expect(await first.exited).toBe(0);
  expect(await second.exited).toBe(0);
  expect(existsSync(join(control, "overlap")) ? readFileSync(join(control, "overlap"), "utf8") : null).toBeNull();
  expect(readdirSync(locks)).toEqual([]);
});
