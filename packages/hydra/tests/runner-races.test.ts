import { afterEach, describe, expect, test } from "bun:test";
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { attempt } from "@r5n/cli-core";
import { createExclusive, withRunnerLock } from "../src/providers/runner-lock";
import type { HydraConfig } from "../src/types";
import { CLI_PATH } from "./helpers/cli";
import {
  addDownload,
  addRunner,
  cleanupFleets,
  FAILURE,
  type Fleet,
  fixture,
  run,
  SUCCESS,
  script,
} from "./helpers/runner-fleet";

const LISTENER_RUN = '#!/bin/sh\nexec /bin/sh "$PWD/bin/Runner.Listener"\n';
const LISTENER = "#!/bin/sh\nwhile true; do sleep 0.1; done\n";
const SLOW_EXIT_LISTENER = "#!/bin/sh\ntrap 'sleep 1.5; exit 0' TERM\nwhile true; do sleep 0.1; done\n";
const TERMINATING_LISTENER =
  "#!/bin/sh\ntrap 'touch terminating; sleep 1.5; exit 0' TERM\nwhile true; do sleep 0.1; done\n";
const SLOW_PS = '#!/bin/sh\nsleep 0.5\nexec /bin/ps "$@"\n';
const PS_LINE = /^\s*(\d+)\s+(\d+)\s+(.*)$/;
const RACE_TEST_TIMEOUT_MS = 90_000;
const WAIT_MS = 20_000;
const POLL_MS = 50;
const SUPERVISOR_INTERVALS_MS = 3_000;
const SETTLE_MS = 500;
const RUNNER_IDS = ["runner-1", "runner-2", "runner-3", "runner-4"];
const QUIET = ["--check-interval", "0", "--reconcile-interval", "0"];
const CONTENDERS = 20;
const LOCK_CONTENDERS = 8;
const HOLD_MS = 5;

type Listener = { pgid: number; pid: number };

const children: ChildProcess[] = [];
const supervisors: { kill(signal?: number | NodeJS.Signals): void }[] = [];
const directories: string[] = [];
const scratch: string[] = [];

afterEach(async () => {
  for (const child of supervisors.splice(0)) child.kill("SIGKILL");
  for (const directory of directories.splice(0)) {
    for (const listener of await listeners(directory)) attempt(() => process.kill(-listener.pgid, "SIGKILL"));
  }
  for (const child of children.splice(0)) child.kill("SIGKILL");
  for (const root of scratch.splice(0)) rmSync(root, { force: true, recursive: true });
  await cleanupFleets();
});

function runner(f: Fleet, id: string, listener = LISTENER): string {
  const directory = addRunner(f, id);
  script(join(directory, "run.sh"), LISTENER_RUN);
  rmSync(join(directory, "bin/Runner.Listener"));
  script(join(directory, "bin/Runner.Listener"), listener);
  directories.push(directory);
  return directory;
}

async function listeners(directory: string): Promise<Listener[]> {
  const out = await Bun.$`/bin/ps -A -o pid= -o pgid= -o command=`.quiet().text();
  return out.split("\n").flatMap((line) => {
    const match = line.match(PS_LINE);
    if (!match || !(match[3] as string).includes(`${directory}/bin/Runner.Listener`)) return [];
    return [{ pgid: Number(match[2]), pid: Number(match[1]) }];
  });
}

function untrackedListener(directory: string): ChildProcess {
  const child = spawn("/bin/sh", [join(directory, "bin/Runner.Listener")], {
    cwd: directory,
    detached: true,
    stdio: "ignore",
  });
  children.push(child);
  return child;
}

function orphanedListener(directory: string): void {
  const leader = spawn("/bin/sh", ["-c", `/bin/sh "${join(directory, "bin/Runner.Listener")}" & exit 0`], {
    cwd: directory,
    detached: true,
    stdio: "ignore",
  });
  children.push(leader);
}

async function exitedPid(): Promise<number> {
  const gone = spawn("true", [], { stdio: "ignore" });
  await new Promise((resolve) => gone.once("exit", resolve));
  return gone.pid as number;
}

function pidOf(directory: string): number | undefined {
  const path = join(directory, ".pid");
  return existsSync(path) ? Number(readFileSync(path, "utf8")) : undefined;
}

function desired(f: Fleet): (string | undefined)[] {
  const config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
  return (config.runners ?? []).map((entry) => entry.desired);
}

async function until(what: string, ready: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!(await ready())) {
    if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${what}`);
    await Bun.sleep(POLL_MS);
  }
}

function supervisor(f: Fleet) {
  const child = Bun.spawn([process.execPath, CLI_PATH, "supervise", "--interval", "1", ...QUIET], {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: join(f.root, "user"),
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      HYDRA_TEST_ROOT: f.root,
      NO_COLOR: "1",
      PATH: `${f.bin}:${process.env.PATH}`,
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  supervisors.push(child);
  return child;
}

describe("hydra stop beside a running supervisor", () => {
  test(
    "records desired: stopped before it signals, so no supervisor pass starts a runner it stopped",
    async () => {
      const f = fixture();
      addDownload(f.root);
      const runners = RUNNER_IDS.map((id) => runner(f, id, SLOW_EXIT_LISTENER));
      for (const entry of f.config.runners ?? []) entry.desired = "running";
      writeFileSync(f.configPath, JSON.stringify(f.config));
      supervisor(f);
      await until("every runner to start", async () =>
        (await Promise.all(runners.map(listeners))).every((found) => found.length === 1),
      );

      const stopped = await run(f, ["stop", "default", "--concurrency", "1", "--json"]);
      await Bun.sleep(SUPERVISOR_INTERVALS_MS);

      expect(stopped.exitCode).toBe(SUCCESS);
      expect(JSON.parse(stopped.stdout).stopped).toEqual(RUNNER_IDS);
      expect(desired(f)).toEqual(RUNNER_IDS.map(() => "stopped"));
      expect((await Promise.all(runners.map(listeners))).flat()).toEqual([]);
    },
    RACE_TEST_TIMEOUT_MS,
  );
});

describe("a removal that fails after it stopped the runner", () => {
  test.each([
    ["remove", ["remove", "default", "runner-1", "--json"]],
    ["profile --remove", ["profile", "--remove", "default", "--yes", "--json"]],
  ])("%s leaves the record as desired: stopped, so the supervisor does not start it again", async (_, argv) => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    expect((await run(f, ["start", "default", "runner-1"])).exitCode).toBe(SUCCESS);
    await until("the listener", async () => (await listeners(directory)).length === 1);

    const result = await run(f, argv, { HYDRA_FAIL_ID: "runner-1" });

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain("Failed to deregister runner runner-1");
    expect(desired(f)).toEqual(["stopped"]);
    expect(await listeners(directory)).toEqual([]);
  });
});

describe("a listener Hydra does not track", () => {
  test("hydra start adopts a listener whose .pid was deleted instead of starting a second one", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    expect((await run(f, ["start", "default", "runner-1"])).exitCode).toBe(SUCCESS);
    await until("the listener", async () => (await listeners(directory)).length === 1);
    rmSync(join(directory, ".pid"));

    const result = await run(f, ["start", "default", "runner-1", "--json"]);
    await Bun.sleep(SETTLE_MS);

    const found = await listeners(directory);
    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout)).toMatchObject({ running: ["runner-1"], started: [] });
    expect(found).toHaveLength(1);
    expect(pidOf(directory)).toBe(found[0]?.pgid);
  });

  test("hydra stop stops it instead of reporting the runner not running", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    untrackedListener(directory);
    await until("the listener", async () => (await listeners(directory)).length === 1);

    const result = await run(f, ["stop", "default", "runner-1", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout)).toMatchObject({ notRunning: [], stopped: ["runner-1"] });
    expect(await listeners(directory)).toEqual([]);
  });

  test("listeners in two process groups make start refuse and stop signal both groups", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    untrackedListener(directory);
    untrackedListener(directory);
    await until("both listeners", async () => (await listeners(directory)).length === 2);

    const started = await run(f, ["start", "default", "runner-1", "--json"]);
    const stopped = await run(f, ["stop", "default", "runner-1", "--json"]);

    expect(started.exitCode).toBe(FAILURE);
    expect(JSON.parse(started.stdout).failed).toEqual([
      expect.objectContaining({ _tag: "RunnerUntracked", id: "runner-1" }),
    ]);
    expect(stopped.exitCode).toBe(SUCCESS);
    expect(JSON.parse(stopped.stdout).stopped).toEqual(["runner-1"]);
    expect(await listeners(directory)).toEqual([]);
  });
});

describe("an orphaned listener whose run.sh has exited", () => {
  test("makes start refuse instead of launching a second listener, and stop stops it", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    orphanedListener(directory);
    await until("the orphaned listener", async () => (await listeners(directory)).length === 1);

    const started = await run(f, ["start", "default", "runner-1", "--json"]);
    await Bun.sleep(SETTLE_MS);
    const found = await listeners(directory);
    const stopped = await run(f, ["stop", "default", "runner-1", "--json"]);

    expect(started.exitCode).toBe(FAILURE);
    expect(JSON.parse(started.stdout).failed).toEqual([
      expect.objectContaining({ _tag: "RunnerUntracked", id: "runner-1" }),
    ]);
    expect(found).toHaveLength(1);
    expect(stopped.exitCode).toBe(SUCCESS);
    expect(JSON.parse(stopped.stdout).stopped).toEqual(["runner-1"]);
    expect(await listeners(directory)).toEqual([]);
  });
});

describe("a stop whose runner gets a new .pid while it exits", () => {
  test("leaves the new .pid in place", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1", TERMINATING_LISTENER);
    expect((await run(f, ["start", "default", "runner-1"])).exitCode).toBe(SUCCESS);
    await until("the listener", async () => (await listeners(directory)).length === 1);

    const stopping = run(f, ["stop", "default", "runner-1", "--json"]);
    await until("the listener to receive SIGTERM", async () => existsSync(join(directory, "terminating")));
    const replacement = String(await exitedPid());
    writeFileSync(join(directory, ".pid"), replacement);
    const stopped = await stopping;

    expect(stopped.exitCode).toBe(SUCCESS);
    expect(JSON.parse(stopped.stdout).stopped).toEqual(["runner-1"]);
    expect(readFileSync(join(directory, ".pid"), "utf8")).toBe(replacement);
  });
});

describe("the runner lock", () => {
  test("lets one holder in at a time, also when every contender finds an abandoned lock", async () => {
    const root = mkdtempSync(join(tmpdir(), "hydra-lock-"));
    scratch.push(root);
    writeFileSync(join(root, ".hydra.lock"), `${await exitedPid()}\nabandoned\n`);
    const inside = { most: 0, now: 0, runs: 0 };

    await Promise.all(
      Array.from({ length: LOCK_CONTENDERS }, () =>
        withRunnerLock("runner-1", root, async () => {
          inside.now++;
          inside.runs++;
          inside.most = Math.max(inside.most, inside.now);
          await Bun.sleep(HOLD_MS);
          inside.now--;
        }),
      ),
    );

    expect(inside).toEqual({ most: 1, now: 0, runs: LOCK_CONTENDERS });
    expect(readdirSync(root)).toEqual([]);
  });
});

describe("two starts at once", () => {
  test("launch one listener, because each holds the runner's lock from reading .pid to writing it", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    script(join(f.bin, "ps"), SLOW_PS);

    const results = await Promise.all([
      run(f, ["start", "default", "runner-1", "--json"]),
      run(f, ["start", "default", "runner-1", "--json"]),
    ]);
    await Bun.sleep(SETTLE_MS);

    const found = await listeners(directory);
    expect(results.map((result) => result.exitCode)).toEqual([SUCCESS, SUCCESS]);
    expect(results.flatMap((result) => JSON.parse(result.stdout).started)).toEqual(["runner-1"]);
    expect(found).toHaveLength(1);
    expect(pidOf(directory)).toBe(found[0]?.pgid);
    expect(existsSync(join(directory, ".hydra.lock"))).toBe(false);
  });
});

describe("the supervisor's pid file", () => {
  test("two supervisors started at once: exactly one keeps running", async () => {
    const f = fixture();
    addDownload(f.root);
    script(join(f.bin, "ps"), SLOW_PS);

    const first = supervisor(f);
    const second = supervisor(f);
    const exited = await Promise.race([first.exited, second.exited]);
    await Bun.sleep(SETTLE_MS * 2);

    const running = [first, second].filter((child) => child.exitCode === null);
    const pid = Number(readFileSync(join(f.root, ".hydra/supervisor/.pid"), "utf8"));
    expect(exited).toBe(FAILURE);
    expect(running).toHaveLength(1);
    expect(pid).toBe(running[0]?.pid as number);
  });

  test("is created by exactly one of many callers at once, with nothing left beside it", async () => {
    const root = mkdtempSync(join(tmpdir(), "hydra-lock-"));
    scratch.push(root);
    const path = join(root, ".pid");

    const created = await Promise.all(
      Array.from({ length: CONTENDERS }, (_, index) => createExclusive(path, String(index))),
    );

    const winner = created.indexOf(true);
    expect(created.filter(Boolean)).toHaveLength(1);
    expect(readFileSync(path, "utf8")).toBe(String(winner));
    expect(readdirSync(root)).toEqual([".pid"]);
  });

  test("a supervisor that exits leaves a pid file it no longer owns alone", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    for (const entry of f.config.runners ?? []) entry.desired = "running";
    writeFileSync(f.configPath, JSON.stringify(f.config));
    const child = supervisor(f);
    const path = join(f.root, ".hydra/supervisor/.pid");
    await until("the supervisor's first pass", async () => (await listeners(directory)).length === 1);
    const other = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
    children.push(other);
    writeFileSync(path, String(other.pid));

    child.kill("SIGTERM");
    expect(await child.exited).toBe(SUCCESS);

    expect(readFileSync(path, "utf8")).toBe(String(other.pid));
  });

  test("a pid file naming a process that has exited is replaced", async () => {
    const f = fixture();
    addDownload(f.root);
    const path = join(f.root, ".hydra/supervisor/.pid");
    mkdirSync(join(f.root, ".hydra/supervisor"));
    writeFileSync(path, String(await exitedPid()));

    const result = await run(f, ["supervise", "--once", ...QUIET]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(existsSync(path)).toBe(false);
  });
});
