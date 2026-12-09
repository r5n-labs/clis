import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HydraConfig } from "../src/types";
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

const COUNTING_RUN = "#!/bin/sh\necho started >> launches\nwhile true; do sleep 1; done\n";
const STUBBORN_RUN = "#!/bin/sh\ntrap '' TERM\necho started >> launches\nwhile true; do sleep 1; done\n";
const STOP_TEST_TIMEOUT_MS = 60_000;
const LAUNCH_WAIT_MS = 5_000;
const POLL_MS = 20;

afterEach(cleanupFleets);

function runner(f: Fleet, id: string, source = COUNTING_RUN): string {
  const directory = addRunner(f, id);
  script(join(directory, "run.sh"), source);
  return directory;
}

function launches(directory: string): number {
  const path = join(directory, "launches");
  return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").length : 0;
}

async function launched(directory: string): Promise<void> {
  const deadline = Date.now() + LAUNCH_WAIT_MS;
  while (launches(directory) === 0 && Date.now() < deadline) await Bun.sleep(POLL_MS);
}

function desired(f: Fleet, id: string): string | undefined {
  const config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
  return config.runners?.find((entry) => entry.id === id)?.desired;
}

describe("a runner id given twice", () => {
  test("start launches one run.sh process", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");

    const result = await run(f, ["start", "default", "runner-1", "runner-1", "--json"]);
    await launched(directory);
    await Bun.sleep(POLL_MS * 10);

    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout)).toMatchObject({ failed: [], running: [], started: ["runner-1"] });
    expect(launches(directory)).toBe(1);
  });

  test("stop and remove act once", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = runner(f, "runner-1");
    expect((await run(f, ["start", "default", "runner-1"])).exitCode).toBe(SUCCESS);

    const stopped = await run(f, ["stop", "default", "runner-1", "runner-1", "--json"]);
    const removed = await run(f, ["remove", "default", "runner-1", "runner-1", "--json"]);

    expect(stopped.exitCode).toBe(SUCCESS);
    expect(JSON.parse(stopped.stdout)).toMatchObject({ failed: [], notRunning: [], stopped: ["runner-1"] });
    expect(removed.exitCode).toBe(SUCCESS);
    expect(JSON.parse(removed.stdout).removed).toEqual(["runner-1"]);
    expect(readFileSync(join(f.root, "config-args"), "utf8").trim().split("\n")).toHaveLength(1);
    expect(existsSync(directory)).toBe(false);
  });
});

describe("a stop that times out", () => {
  test(
    "exits 1 with RunnerStillStopping and records desired: stopped",
    async () => {
      const f = fixture();
      addDownload(f.root);
      const directory = runner(f, "runner-1", STUBBORN_RUN);
      expect((await run(f, ["start", "default", "runner-1"])).exitCode).toBe(SUCCESS);
      await launched(directory);
      expect(desired(f, "runner-1")).toBe("running");

      const result = await run(f, ["stop", "default", "runner-1", "--json"]);

      expect(result.exitCode).toBe(FAILURE);
      expect(JSON.parse(result.stdout).failed).toEqual([
        expect.objectContaining({ _tag: "RunnerStillStopping", id: "runner-1" }),
      ]);
      expect(desired(f, "runner-1")).toBe("stopped");
    },
    STOP_TEST_TIMEOUT_MS,
  );
});

describe("a stop that fails another way", () => {
  test("exits 1 with the failure and records desired: stopped", async () => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1");
    const [entry] = f.config.runners ?? [];
    if (!entry) throw new Error("Missing test runner");
    entry.desired = "running";
    writeFileSync(f.configPath, JSON.stringify(f.config));
    script(join(f.bin, "ps"), "#!/bin/sh\necho 'ps is unavailable' >&2\nexit 1\n");

    const result = await run(f, ["stop", "default", "runner-1", "--json"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(JSON.parse(result.stdout).failed).toEqual([
      expect.objectContaining({ id: "runner-1", message: "Cannot list the host's processes with ps" }),
    ]);
    expect(desired(f, "runner-1")).toBe("stopped");
  });
});

describe("unknown names", () => {
  test("an unknown profile exits 1 and lists the known profiles", async () => {
    const f = fixture();
    addDownload(f.root);
    f.config.profiles.other = { ...f.profile, name: "other" };
    runner(f, "runner-1");

    const results = await Promise.all([
      run(f, ["start", "nope"]),
      run(f, ["stop", "nope"]),
      run(f, ["remove", "nope"]),
    ]);

    for (const result of results) {
      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain('Profile "nope" not found');
      expect(result.output).toContain("Known profiles: default, other");
    }
  });

  test("an unknown runner id exits 1 and lists the profile's runner ids", async () => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1");
    runner(f, "runner-2");

    const results = await Promise.all([
      run(f, ["start", "default", "runner-9"]),
      run(f, ["stop", "default", "runner-9"]),
      run(f, ["remove", "default", "runner-9"]),
    ]);

    for (const result of results) {
      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain('Runner "runner-9" not found');
      expect(result.output).toContain("Known runners: runner-1, runner-2");
    }
  });
});

describe("JSON mode", () => {
  test("status and remove do not repeat their text reports on stderr", async () => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1");

    const status = await run(f, ["status", "--json"]);
    const remove = await run(f, ["remove", "default", "runner-1", "--dry-run", "--json"]);

    expect(status.exitCode).toBe(SUCCESS);
    expect(status.stderr).not.toContain("runner(s) total");
    expect(status.stderr).not.toContain(f.profile.url);
    expect(remove.exitCode).toBe(SUCCESS);
    expect(JSON.parse(remove.stdout).plan).toHaveLength(1);
    expect(remove.stderr).not.toContain("would remove");
  });
});
