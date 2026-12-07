import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DesiredState } from "../src/types";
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

const LOOPING_RUN = "#!/bin/sh\necho ready > started\nwhile true; do sleep 1; done\n";
const WAIT_MS = 15_000;
const POLL_MS = 50;
const QUIET = ["--check-interval", "0", "--reconcile-interval", "0"];
const spawned: { kill(signal?: number | NodeJS.Signals): void }[] = [];
const runnerDirectories: string[] = [];

function runner(f: Fleet, id: string, desired?: DesiredState): string {
  const directory = addRunner(f, id);
  script(join(directory, "run.sh"), LOOPING_RUN);
  runnerDirectories.push(directory);
  const entry = f.config.runners?.find((candidate) => candidate.id === id);
  if (entry && desired) entry.desired = desired;
  writeFileSync(f.configPath, JSON.stringify(f.config));
  return directory;
}

function pidOf(directory: string): number | undefined {
  const path = join(directory, ".pid");
  return existsSync(path) ? Number(readFileSync(path, "utf8")) : undefined;
}

function alive(pid: number | undefined): boolean {
  if (pid === undefined) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function until<T>(what: string, read: () => T | undefined | false): Promise<T> {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    const value = read();
    if (value) return value;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`Timed out waiting for ${what}`);
}

function supervisor(f: Fleet, ...flags: string[]) {
  const child = Bun.spawn([process.execPath, CLI_PATH, "supervise", ...flags], {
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
  spawned.push(child);
  return child;
}

afterEach(async () => {
  for (const child of spawned.splice(0)) child.kill("SIGKILL");
  for (const directory of runnerDirectories.splice(0)) {
    const pid = pidOf(directory);
    if (pid !== undefined && alive(pid)) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // The runner is already gone.
      }
    }
  }
  await cleanupFleets();
});

describe("hydra supervise", () => {
  test("--once starts the runners that should be running and leaves the others alone", async () => {
    const f = fixture();
    addDownload(f.root);
    const wanted = runner(f, "runner-1", "running");
    const stopped = runner(f, "runner-2", "stopped");
    const undecided = runner(f, "runner-3");

    const result = await run(f, ["supervise", "--once", ...QUIET]);

    expect(result.exitCode).toBe(SUCCESS);
    await until("runner-1 to start", () => existsSync(join(wanted, "started")));
    expect(alive(pidOf(wanted))).toBe(true);
    expect(pidOf(stopped)).toBeUndefined();
    expect(pidOf(undecided)).toBeUndefined();
    expect(result.stdout).toContain("default/runner-1 was not running; started it");
  });

  test("starts a runner again after it dies, and leaves the runners running when it is stopped", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1", "running");

    const child = supervisor(f, "--interval", "1", ...QUIET);
    const first = await until("the first start", () => pidOf(directory));
    await until("runner-1 to start", () => existsSync(join(directory, "started")));
    process.kill(-first, "SIGKILL");
    const second = await until("a restart", () => {
      const pid = pidOf(directory);
      return pid !== undefined && pid !== first && alive(pid) ? pid : undefined;
    });

    child.kill("SIGTERM");
    const exitCode = await child.exited;

    expect(exitCode).toBe(SUCCESS);
    expect(alive(second)).toBe(true);
    expect(existsSync(join(f.root, ".hydra/supervisor/.pid"))).toBe(false);
  });

  test("refuses to run beside another supervisor of the same home", async () => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1", "running");

    const first = supervisor(f, "--interval", "1", ...QUIET);
    await until("the first supervisor's pid file", () => existsSync(join(f.root, ".hydra/supervisor/.pid")));
    const second = await run(f, ["supervise", "--once", ...QUIET]);

    expect(second.exitCode).toBe(FAILURE);
    expect(second.output).toContain("Another supervisor already runs");
    first.kill("SIGTERM");
    await first.exited;
  });

  test("refuses a home without profiles", async () => {
    const f = fixture();
    f.config.profiles = {};
    writeFileSync(f.configPath, JSON.stringify(f.config));

    const result = await run(f, ["supervise", "--once"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain("No profiles configured");
  });

  test.each(["--interval=0", "--check-interval=-1", "--offline-after=0", "--reconcile-interval=1.5"])(
    "refuses %s",
    async (flag) => {
      const f = fixture();
      addDownload(f.root);
      runner(f, "runner-1", "running");

      const result = await run(f, ["supervise", "--once", flag]);

      expect(result.exitCode).toBe(2);
      expect(result.output).toContain("must be a");
    },
  );
});
