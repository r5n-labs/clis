import { expect, spyOn, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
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

test("concurrent processes replacing one stale lock leave exactly one holder", async () => {
  const f = await emptyProject();
  writeFileSync(f.lockPath, JSON.stringify({ pid: await finishedPid(), host: hostname(), token: "stale" }));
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
  const outcomes = readdirSync(results).map((name) => readFileSync(join(results, name), "utf8"));
  expect(outcomes.filter((outcome) => outcome === "locked")).toHaveLength(1);
  for (const outcome of outcomes.filter((value) => value !== "locked"))
    expect(outcome).toContain("Argus cache is locked");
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
