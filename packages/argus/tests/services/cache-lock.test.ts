import { expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { EvaluationStore } from "../../src/storage/EvaluationStore";
import { cli, fixture } from "../helpers";

const SIGTERM_EXIT_CODE = 143;
const LOCK_TIMEOUT_MS = 5000;
const POLL_INTERVAL_MS = 10;
const READ_ONLY_DIRECTORY_MODE = 0o500;
const WRITABLE_DIRECTORY_MODE = 0o700;
const RACE_PROCESSES = 12;
const RACE_START_DELAY_MS = 2000;
const RACE_TIMEOUT_MS = 20000;

async function emptyProject() {
  const f = fixture();
  expect((await cli(f.loaded.root, ["init", "--config", f.loaded.path])).code).toBe(0);
  mkdirSync(f.store.directory, { recursive: true });
  return { ...f, lockPath: join(f.store.directory, "run.lock") };
}

async function finishedPid(): Promise<number> {
  const child = Bun.spawn(["true"]);
  await child.exited;
  return child.pid;
}

function ownerFile(pid: number, host = hostname(), token = "owner"): string {
  return JSON.stringify({ pid, host, token });
}

function onProbe(pid: number, between: () => void) {
  const probe = process.kill.bind(process);
  return spyOn(process, "kill").mockImplementation(((target: number, signal?: string | number) => {
    if (target === pid) between();
    return probe(target, signal);
  }) as typeof process.kill);
}

const OBSERVED_CALLS = {
  renameSync: fs.renameSync,
  linkSync: fs.linkSync,
  unlinkSync: fs.unlinkSync,
  openSync: fs.openSync,
  closeSync: fs.closeSync,
  writeSync: fs.writeSync,
  writeFileSync: fs.writeFileSync,
  readFileSync: fs.readFileSync,
};

function watchFiles(directory: string, files: ReadonlyMap<string, string>) {
  const read = fs.readFileSync;
  const exists = fs.existsSync;
  const disturbed: string[] = [];
  const intruders: Array<() => void> = [];
  let inside = false;
  const spies = Object.entries(OBSERVED_CALLS).map(([name, function_]) => {
    const original = function_ as (...args: unknown[]) => unknown;
    return spyOn(fs, name as keyof typeof OBSERVED_CALLS).mockImplementation(((...args: unknown[]) => {
      if (!inside) {
        inside = true;
        for (const [path, content] of files)
          if (!exists(path) || read(path, "utf8") !== content) disturbed.push(`${name}: ${path}`);
        try {
          intruders.push(new EvaluationStore(directory).lock());
        } catch {}
        inside = false;
      }
      return original(...args);
    }) as never);
  });
  return {
    disturbed,
    intruders,
    stop() {
      for (const spy of spies) spy.mockRestore();
    },
  };
}

function onceBetween(pid: number, condition: () => boolean, action: () => void) {
  let done = false;
  return onProbe(pid, () => {
    if (done || !condition()) return;
    done = true;
    action();
  });
}

test("run replaces a lock left by a terminated process on this host and releases its own", async () => {
  const f = await emptyProject();
  writeFileSync(f.lockPath, JSON.stringify({ pid: await finishedPid(), host: hostname(), token: "stale" }));
  const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(result.code).toBe(0);
  expect(result.stderr).toContain("Removed stale Argus cache lock");
  expect(existsSync(f.lockPath)).toBe(false);
});

test.each([
  ["a running process", async () => ({ pid: process.pid, host: hostname() })],
  ["another host", async () => ({ pid: await finishedPid(), host: `${hostname()}-elsewhere` })],
  ["an unreadable owner", async () => "not json"],
])("run keeps a lock held by %s", async (_name, owner) => {
  const f = await emptyProject();
  const value = await owner();
  const contents = typeof value === "string" ? value : JSON.stringify(value);
  writeFileSync(f.lockPath, contents);
  const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("Argus cache is locked");
  expect(readFileSync(f.lockPath, "utf8")).toBe(contents);
});

async function racingOutcomes(f: Awaited<ReturnType<typeof emptyProject>>): Promise<string[]> {
  const results = join(f.directory, "lock-results");
  const done = join(f.directory, "lock-done");
  mkdirSync(results);
  const script = join(f.directory, "race-lock.ts");
  const store = resolve(import.meta.dir, "../../src/storage/EvaluationStore.ts");
  writeFileSync(
    script,
    [
      `import { existsSync, writeFileSync } from "node:fs";`,
      `import { EvaluationStore } from ${JSON.stringify(store)};`,
      `const [result, start] = [process.argv[2] ?? "", Number(process.argv[3])];`,
      "while (Date.now() < start) {}",
      "try {",
      `  const release = new EvaluationStore(${JSON.stringify(f.store.directory)}).lock();`,
      `  writeFileSync(result, "locked");`,
      `  while (!existsSync(${JSON.stringify(done)})) await Bun.sleep(${POLL_INTERVAL_MS});`,
      "  release();",
      "} catch (error) {",
      "  writeFileSync(result, error instanceof Error ? error.message : String(error));",
      "}",
    ].join("\n"),
  );
  const start = Date.now() + RACE_START_DELAY_MS;
  const children = Array.from({ length: RACE_PROCESSES }, (_, index) =>
    Bun.spawn(["bun", script, join(results, String(index)), String(start)], { stdout: "ignore", stderr: "ignore" }),
  );
  try {
    const deadline = Date.now() + RACE_TIMEOUT_MS;
    while (readdirSync(results).length < RACE_PROCESSES) {
      if (Date.now() > deadline) throw new Error("Racing processes never reported");
      await Bun.sleep(POLL_INTERVAL_MS);
    }
  } finally {
    writeFileSync(done, "");
    await Promise.all(children.map((child) => child.exited));
  }
  return readdirSync(results).map((name) => readFileSync(join(results, name), "utf8"));
}

function expectOneHolder(outcomes: string[]): void {
  expect(outcomes.filter((outcome) => outcome === "locked")).toHaveLength(1);
  for (const outcome of outcomes.filter((value) => value !== "locked"))
    expect(outcome).toContain("Argus cache is locked");
}

test("concurrent processes replacing one stale lock leave exactly one holder", async () => {
  const f = await emptyProject();
  writeFileSync(f.lockPath, ownerFile(await finishedPid(), hostname(), "stale"));
  expectOneHolder(await racingOutcomes(f));
  expect(existsSync(f.lockPath)).toBe(false);
});

test("concurrent processes replacing a stale lock and a stale reclaim file leave exactly one holder", async () => {
  const f = await emptyProject();
  writeFileSync(f.lockPath, ownerFile(await finishedPid(), hostname(), "stale"));
  writeFileSync(`${f.lockPath}.reclaim`, ownerFile(await finishedPid(), hostname(), "dead"));
  expectOneHolder(await racingOutcomes(f));
  expect(existsSync(f.lockPath)).toBe(false);
});

test("run leaves a stale lock alone while another process is replacing it", async () => {
  const f = await emptyProject();
  const contents = JSON.stringify({ pid: await finishedPid(), host: hostname(), token: "stale" });
  writeFileSync(f.lockPath, contents);
  writeFileSync(`${f.lockPath}.reclaim`, "");
  const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("Argus cache is locked");
  expect(result.stderr).toContain("run.lock.reclaim");
  expect(readFileSync(f.lockPath, "utf8")).toBe(contents);
});

test("run replaces a reclaim file left by a terminated process together with the stale lock", async () => {
  const f = await emptyProject();
  writeFileSync(f.lockPath, ownerFile(await finishedPid(), hostname(), "stale"));
  writeFileSync(`${f.lockPath}.reclaim`, ownerFile(await finishedPid(), hostname(), "dead"));
  const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(result.code).toBe(0);
  expect(result.stderr).toContain("Removed stale Argus reclaim file");
  expect(result.stderr).toContain("Removed stale Argus cache lock");
  expect(readdirSync(f.store.directory).filter((name) => name.startsWith("run.lock"))).toEqual([]);
});

test.each([
  ["a running process", async () => ownerFile(process.pid, hostname(), "live")],
  ["another host", async () => ownerFile(await finishedPid(), `${hostname()}-elsewhere`, "foreign")],
])("run keeps a reclaim file held by %s", async (_name, owner) => {
  const f = await emptyProject();
  const lock = ownerFile(await finishedPid(), hostname(), "stale");
  const guard = await owner();
  writeFileSync(f.lockPath, lock);
  writeFileSync(`${f.lockPath}.reclaim`, guard);
  const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("Argus cache is locked");
  expect(result.stderr).toContain("run.lock.reclaim");
  expect(readFileSync(f.lockPath, "utf8")).toBe(lock);
  expect(readFileSync(`${f.lockPath}.reclaim`, "utf8")).toBe(guard);
});

test("a live lock that took the place of a stale one while it was being replaced is never moved, so it never has to be put back, and stays the only lock", async () => {
  const f = await emptyProject();
  const stalePid = await finishedPid();
  writeFileSync(f.lockPath, ownerFile(stalePid, hostname(), "stale"));
  const guard = `${f.lockPath}.reclaim`;
  let watch: ReturnType<typeof watchFiles> | undefined;
  let release: (() => void) | undefined;
  let held = "";
  const kill = onceBetween(
    stalePid,
    () => existsSync(guard),
    () => {
      unlinkSync(f.lockPath);
      release = new EvaluationStore(f.store.directory).lock();
      held = readFileSync(f.lockPath, "utf8");
      watch = watchFiles(f.store.directory, new Map([[f.lockPath, held]]));
    },
  );
  try {
    expect(() => new EvaluationStore(f.store.directory).lock()).toThrow("Argus cache is locked");
  } finally {
    watch?.stop();
    kill.mockRestore();
  }
  expect(release).toBeDefined();
  expect(watch?.disturbed).toEqual([]);
  expect(watch?.intruders).toHaveLength(0);
  expect(() => new EvaluationStore(f.store.directory).lock()).toThrow("Argus cache is locked");
  expect(readFileSync(f.lockPath, "utf8")).toBe(held);
  expect(readdirSync(f.store.directory).filter((name) => name.startsWith("run.lock"))).toEqual(["run.lock"]);
  release?.();
  expect(existsSync(f.lockPath)).toBe(false);
});

test("a stale lock that a person removes before it is replaced is created afresh for exactly one run", async () => {
  const f = await emptyProject();
  const stalePid = await finishedPid();
  writeFileSync(f.lockPath, ownerFile(stalePid, hostname(), "stale"));
  const kill = onceBetween(
    stalePid,
    () => !existsSync(`${f.lockPath}.reclaim`),
    () => unlinkSync(f.lockPath),
  );
  let release: (() => void) | undefined;
  try {
    release = new EvaluationStore(f.store.directory).lock();
  } finally {
    kill.mockRestore();
  }
  expect(JSON.parse(readFileSync(f.lockPath, "utf8")).pid).toBe(process.pid);
  expect(() => new EvaluationStore(f.store.directory).lock()).toThrow("Argus cache is locked");
  release();
  expect(readdirSync(f.store.directory).filter((name) => name.startsWith("run.lock"))).toEqual([]);
});

test("a stale lock is overwritten in place, whatever its length, and nothing else is left behind", async () => {
  const f = await emptyProject();
  const stale = JSON.stringify({
    pid: await finishedPid(),
    host: hostname(),
    token: "stale",
    padding: "x".repeat(400),
  });
  writeFileSync(f.lockPath, stale);
  const release = f.store.lock();
  const held = JSON.parse(readFileSync(f.lockPath, "utf8"));
  expect(held.pid).toBe(process.pid);
  expect(held.token).not.toBe("stale");
  expect(() => new EvaluationStore(f.store.directory).lock()).toThrow("Argus cache is locked");
  release();
  expect(readdirSync(f.store.directory).filter((name) => name.startsWith("run.lock"))).toEqual([]);
});

test("a stale lock that cannot be opened for replacing is reported with its name and the reclaim file is released", async () => {
  const f = await emptyProject();
  const contents = ownerFile(await finishedPid(), hostname(), "stale");
  writeFileSync(f.lockPath, contents);
  const open = spyOn(fs, "openSync").mockImplementation(((path: fs.PathLike) => {
    if (path === f.lockPath) throw Object.assign(new Error("permission denied"), { code: "EACCES" });
    throw new Error(`unexpected open of ${String(path)}`);
  }) as typeof fs.openSync);
  let failure: unknown;
  try {
    new EvaluationStore(f.store.directory).lock();
  } catch (error) {
    failure = error;
  } finally {
    open.mockRestore();
  }
  expect(failure).toBeInstanceOf(Exit);
  expect((failure as Exit)._tag).toBe("CacheLockReplaceFailed");
  expect((failure as Exit).message).toContain(f.lockPath);
  expect(readFileSync(f.lockPath, "utf8")).toBe(contents);
  expect(existsSync(`${f.lockPath}.reclaim`)).toBe(false);
});

test("a reclaim file that disappears while it is in use does not fail the run that took the lock", async () => {
  const f = await emptyProject();
  const stalePid = await finishedPid();
  writeFileSync(f.lockPath, ownerFile(stalePid, hostname(), "stale"));
  const guard = `${f.lockPath}.reclaim`;
  const kill = onProbe(stalePid, () => {
    if (existsSync(guard)) unlinkSync(guard);
  });
  let release: (() => void) | undefined;
  try {
    release = new EvaluationStore(f.store.directory).lock();
  } finally {
    kill.mockRestore();
  }
  expect(JSON.parse(readFileSync(f.lockPath, "utf8")).pid).toBe(process.pid);
  release();
  expect(readdirSync(f.store.directory).filter((name) => name.startsWith("run.lock"))).toEqual([]);
});

test("a live reclaim file that took the place of a dead one while it was being judged is never moved and stays", async () => {
  const f = await emptyProject();
  const lock = ownerFile(await finishedPid(), hostname(), "stale");
  const deadPid = await finishedPid();
  const guard = `${f.lockPath}.reclaim`;
  const live = ownerFile(process.pid, hostname(), "live");
  writeFileSync(f.lockPath, lock);
  writeFileSync(guard, ownerFile(deadPid, hostname(), "dead"));
  let watch: ReturnType<typeof watchFiles> | undefined;
  const kill = onceBetween(
    deadPid,
    () => readFileSync(guard, "utf8") !== live,
    () => {
      unlinkSync(guard);
      writeFileSync(guard, live);
      watch = watchFiles(f.store.directory, new Map([[guard, live]]));
    },
  );
  try {
    expect(() => new EvaluationStore(f.store.directory).lock()).toThrow("Argus cache is locked");
  } finally {
    watch?.stop();
    kill.mockRestore();
  }
  expect(watch?.disturbed).toEqual([]);
  expect(watch?.intruders).toHaveLength(0);
  expect(readFileSync(guard, "utf8")).toBe(live);
  expect(readFileSync(f.lockPath, "utf8")).toBe(lock);
  expect(
    readdirSync(f.store.directory)
      .filter((name) => name.startsWith("run.lock"))
      .sort(),
  ).toEqual(["run.lock", "run.lock.reclaim"]);
});

test("a second run that judges the same dead reclaim file while the first one replaces it is refused", async () => {
  const f = await emptyProject();
  const stalePid = await finishedPid();
  const deadPid = await finishedPid();
  const guard = `${f.lockPath}.reclaim`;
  writeFileSync(f.lockPath, ownerFile(stalePid, hostname(), "stale"));
  writeFileSync(guard, ownerFile(deadPid, hostname(), "dead"));
  const refusals: string[] = [];
  const kill = onceBetween(
    deadPid,
    () => existsSync(`${guard}.reclaim`),
    () => {
      try {
        new EvaluationStore(f.store.directory).lock()();
      } catch (error) {
        refusals.push(error instanceof Error ? error.message : String(error));
      }
    },
  );
  let release: (() => void) | undefined;
  try {
    release = new EvaluationStore(f.store.directory).lock();
  } finally {
    kill.mockRestore();
  }
  expect(refusals).toHaveLength(1);
  expect(refusals[0]).toContain("Argus cache is locked");
  expect(JSON.parse(readFileSync(f.lockPath, "utf8")).pid).toBe(process.pid);
  release();
  expect(readdirSync(f.store.directory).filter((name) => name.startsWith("run.lock"))).toEqual([]);
});

test("run keeps a stale lock whose reclaim file and that file's own reclaim file were left by terminated processes", async () => {
  const f = await emptyProject();
  const lock = ownerFile(await finishedPid(), hostname(), "stale");
  const second = ownerFile(await finishedPid(), hostname(), "dead-second");
  writeFileSync(f.lockPath, lock);
  writeFileSync(`${f.lockPath}.reclaim`, ownerFile(await finishedPid(), hostname(), "dead-first"));
  writeFileSync(`${f.lockPath}.reclaim.reclaim`, second);
  const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
  expect(result.code).toBe(1);
  expect(result.stderr).toContain("Argus cache is locked");
  expect(result.stderr).toContain("run.lock.reclaim");
  expect(readFileSync(f.lockPath, "utf8")).toBe(lock);
  expect(readFileSync(`${f.lockPath}.reclaim.reclaim`, "utf8")).toBe(second);
});

test("a lock that cannot be created is reported as an IO failure, not as a held lock", async () => {
  const f = await emptyProject();
  chmodSync(f.store.directory, READ_ONLY_DIRECTORY_MODE);
  try {
    const result = await cli(f.loaded.root, ["run", "--config", f.loaded.path]);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain(`Cannot create Argus cache lock: ${f.lockPath}`);
    expect(result.stderr).not.toContain("Argus cache is locked");
  } finally {
    chmodSync(f.store.directory, WRITABLE_DIRECTORY_MODE);
  }
});

test("signal handlers are registered before the lock exists", async () => {
  const f = await emptyProject();
  const lockedAtRegistration: boolean[] = [];
  const once = spyOn(process, "once").mockImplementation(((_event: string, _listener: () => void) => {
    lockedAtRegistration.push(existsSync(f.lockPath));
    return process;
  }) as typeof process.once);
  try {
    f.store.lock()();
  } finally {
    once.mockRestore();
  }
  expect(lockedAtRegistration.length).toBeGreaterThan(0);
  expect(lockedAtRegistration).not.toContain(true);
});

test("a held lock refuses a second holder in the same process and the refusal leaves no signal handlers behind", async () => {
  const f = await emptyProject();
  const release = f.store.lock();
  try {
    const held = readFileSync(f.lockPath, "utf8");
    const listeners = process.listenerCount("SIGTERM");
    expect(() => f.store.lock()).toThrow("Argus cache is locked");
    expect(process.listenerCount("SIGTERM")).toBe(listeners);
    expect(readFileSync(f.lockPath, "utf8")).toBe(held);
  } finally {
    release();
  }
});

test("a terminating signal releases the cache lock", async () => {
  const f = await emptyProject();
  const script = join(f.directory, "hold-lock.ts");
  const store = resolve(import.meta.dir, "../../src/storage/EvaluationStore.ts");
  writeFileSync(
    script,
    `import { EvaluationStore } from ${JSON.stringify(store)};\nnew EvaluationStore(${JSON.stringify(f.store.directory)}).lock();\nconsole.log("locked");\nsetInterval(() => {}, 1000);\n`,
  );
  const child = Bun.spawn(["bun", script], { stdout: "pipe", stderr: "pipe" });
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  while (!existsSync(f.lockPath)) {
    if (Date.now() > deadline) throw new Error("Lock was never taken");
    await Bun.sleep(POLL_INTERVAL_MS);
  }
  child.kill("SIGTERM");
  expect(await child.exited).toBe(SIGTERM_EXIT_CODE);
  expect(existsSync(f.lockPath)).toBe(false);
});

test("readers skip a journal that disappears while they scan the cache", async () => {
  const f = await emptyProject();
  f.write("example.gd", "func value():\n    return 1\n");
  mkdirSync(join(f.store.directory, "pending"));
  symlinkSync(join(f.directory, "committed.json"), join(f.store.directory, "pending", "vanished.json"));
  const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
  expect(result.code).toBe(0);
  expect(JSON.parse(result.stdout).summary.pending).toBe(1);
});
