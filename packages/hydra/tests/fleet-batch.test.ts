import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mapLimit } from "../src/concurrency";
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
  USAGE,
  VERSION,
} from "./helpers/runner-fleet";

const LOOPING_RUN = "#!/bin/sh\necho ready > started\nwhile true; do sleep 1; done\n";
const RUNNER_COUNT = 6;
const CONCURRENCY = 3;
const WAIT_TIMEOUT_SECONDS = "1";
const TASK_MS = 20;
const started: string[] = [];

type StartReport = {
  create: { created: string[]; failed: { _tag: string; id: string }[]; version?: string };
  failed: unknown[];
  started: string[];
};

function savedRunners(f: Fleet): { desired?: string; id: string }[] {
  return (JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig).runners ?? [];
}

function launched(f: Fleet, ids: readonly string[]): string[] {
  return ids.filter((id) => existsSync(join(f.profile.directory, id, ".pid")));
}

function registrationRequests(f: Fleet): string[] {
  return f.api.requests.filter(({ path }) => path.endsWith("/registration-token")).map(({ path }) => path);
}

function runner(f: Fleet, id: string): string {
  const directory = addRunner(f, id);
  script(join(directory, "run.sh"), LOOPING_RUN);
  started.push(directory);
  return directory;
}

function onlineRunners(names: readonly string[]): Parameters<typeof fixture>[0] {
  return (_request, url) =>
    url.pathname === "/repos/example/repo/actions/runners"
      ? Response.json({
          runners: names.map((name, index) => ({ busy: false, id: index + 1, name, status: "online" })),
          total_count: names.length,
        })
      : undefined;
}

afterEach(async () => {
  for (const directory of started.splice(0)) {
    const path = join(directory, ".pid");
    const pid = existsSync(path) ? Number(readFileSync(path, "utf8")) : 0;
    if (pid > 1) {
      try {
        process.kill(-pid, "SIGKILL");
      } catch {
        // The runner is already gone.
      }
    }
  }
  await cleanupFleets();
});

describe("mapLimit", () => {
  test("keeps the order of the results and never runs more tasks than the limit", async () => {
    let running = 0;
    let peak = 0;

    const results = await mapLimit([5, 4, 3, 2, 1, 0], CONCURRENCY, async (value) => {
      running++;
      peak = Math.max(peak, running);
      await Bun.sleep(TASK_MS);
      running--;
      return value * 2;
    });

    expect(results).toEqual([10, 8, 6, 4, 2, 0]);
    expect(peak).toBe(CONCURRENCY);
  });
});

describe("hydra start --create", () => {
  test("registers the runners side by side up to --concurrency, then starts every runner of the profile", async () => {
    const f = fixture();
    addDownload(f.root);

    const result = await run(f, [
      "start",
      "default",
      "--create",
      "--count",
      String(RUNNER_COUNT),
      "--concurrency",
      String(CONCURRENCY),
      "--json",
    ]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as StartReport;
    const ids = Array.from({ length: RUNNER_COUNT }, (_, index) => `runner-${index + 1}`).sort();
    expect(report.create.created.toSorted()).toEqual(ids);
    expect(report.create).toMatchObject({ failed: [], version: VERSION });
    expect(report.started.toSorted()).toEqual(ids);
    expect(report.failed).toEqual([]);
    expect(savedRunners(f).every(({ desired }) => desired === "running")).toBe(true);
    expect(launched(f, ids)).toEqual(ids);
  });

  test("tops the profile up to numberOfMachines and starts the runners it already had", async () => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1");
    f.config.profiles.default = { ...f.profile, numberOfMachines: 2 };
    writeFileSync(f.configPath, JSON.stringify(f.config));

    const result = await run(f, ["start", "--create", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as StartReport;
    expect(report.create.created).toEqual(["runner-2"]);
    expect(report.started.toSorted()).toEqual(["runner-1", "runner-2"]);
    expect(launched(f, ["runner-1", "runner-2"])).toEqual(["runner-1", "runner-2"]);
  });

  test("registers nothing when the profile is full and still starts it", async () => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1");

    const result = await run(f, ["start", "--create", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as StartReport;
    expect(report.create).toEqual({ created: [], failed: [] });
    expect(report.started).toEqual(["runner-1"]);
    expect(registrationRequests(f)).toEqual([]);
  });

  test("starts nothing when a registration fails, keeps the runners that registered and exits 1", async () => {
    const f = fixture();
    addDownload(f.root);

    const result = await run(f, ["start", "default", "--create", "--count", "4", "--concurrency", "1", "--json"], {
      HYDRA_FAIL_ID: "runner-2",
    });

    expect(result.exitCode).toBe(FAILURE);
    const report = JSON.parse(result.stdout) as StartReport;
    expect(report.create.created).toEqual(["runner-1"]);
    expect(report.create.failed.map(({ _tag, id }) => `${id} ${_tag}`)).toEqual(["runner-2 RunnerRegistrationFailed"]);
    expect(report.started).toEqual([]);
    expect(result.stderr).toContain("Some runners were not created, so none was started: runner-2");
    expect(savedRunners(f)).toEqual([expect.objectContaining({ id: "runner-1" })]);
    expect(savedRunners(f)[0]?.desired).toBeUndefined();
    expect(launched(f, ["runner-1"])).toEqual([]);
  });

  test("plain start never registers a runner", async () => {
    const f = fixture();
    addDownload(f.root);
    f.config.profiles.default = { ...f.profile, numberOfMachines: 3 };
    writeFileSync(f.configPath, JSON.stringify(f.config));

    const empty = await run(f, ["start"]);
    runner(f, "runner-1");
    const partial = await run(f, ["start", "--json"]);

    expect(empty.exitCode).toBe(FAILURE);
    expect(empty.output).toContain("Run hydra start --create to provision runners");
    expect(partial.exitCode).toBe(SUCCESS);
    expect(JSON.parse(partial.stdout)).not.toHaveProperty("create");
    expect(savedRunners(f).map(({ id }) => id)).toEqual(["runner-1"]);
    expect(registrationRequests(f)).toEqual([]);
  });

  test.each([
    { argv: ["start", "--count", "2"], message: "--count needs --create" },
    { argv: ["start", "default", "runner-1", "--create"], message: "--create starts the whole profile" },
    { argv: ["start", "--create", "--count", "0"], message: "Runner count must be a positive safe integer" },
    { argv: ["start", "--create", "--count", "1.5"], message: "Runner count must be a positive safe integer" },
    { argv: ["start", "--create", "--count=-1"], message: "Runner count must be a positive safe integer" },
    { argv: ["start", "--create", "--count", "two"], message: "Invalid number for --count" },
  ])("$argv exits 2 and changes nothing", async ({ argv, message }) => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1");
    const original = readFileSync(f.configPath, "utf8");

    const result = await run(f, argv);

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain(message);
    expect(readFileSync(f.configPath, "utf8")).toBe(original);
    expect(launched(f, ["runner-1"])).toEqual([]);
    expect(f.api.requests).toEqual([]);
  });

  test.each(["0", "-1", "1.5"])("refuses --concurrency %s", async (value) => {
    const f = fixture();
    addDownload(f.root);

    const result = await run(f, ["start", "--create", "--count", "2", `--concurrency=${value}`]);

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain("--concurrency must be a positive whole number");
  });
});

describe("hydra start and stop", () => {
  test("record whether each runner should be running, for the supervisor to act on", async () => {
    const f = fixture();
    addDownload(f.root);
    runner(f, "runner-1");
    runner(f, "runner-2");

    const start = await run(f, ["start", "default", "runner-1"]);

    expect(start.exitCode).toBe(SUCCESS);
    expect(savedRunners(f)).toMatchObject([{ desired: "running", id: "runner-1" }, { id: "runner-2" }]);
    expect(savedRunners(f)[1]?.desired).toBeUndefined();

    const stop = await run(f, ["stop", "default", "runner-1"]);

    expect(stop.exitCode).toBe(SUCCESS);
    expect(savedRunners(f)[0]).toMatchObject({ desired: "stopped", id: "runner-1" });
  });

  test("leave the intent of a runner that failed to start alone", async () => {
    const f = fixture();
    addDownload(f.root);
    addRunner(f, "runner-1");

    const result = await run(f, ["start"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(savedRunners(f)[0]?.desired).toBeUndefined();
  });

  test("start --wait returns once GitHub shows every started runner online", async () => {
    const f = fixture(onlineRunners(["runner-1", "runner-2"]));
    addDownload(f.root);
    runner(f, "runner-1");
    runner(f, "runner-2");

    const result = await run(f, ["start", "--wait", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    const report = JSON.parse(result.stdout) as { waiting: { online: string[]; pending: string[] } };
    expect(report.waiting).toEqual({ online: ["runner-1", "runner-2"], pending: [] });
  });

  test("start --wait exits 1 and names the runners GitHub still shows offline after --timeout", async () => {
    const f = fixture(onlineRunners(["runner-1"]));
    addDownload(f.root);
    runner(f, "runner-1");
    runner(f, "runner-2");

    const result = await run(f, ["start", "--wait", "--timeout", WAIT_TIMEOUT_SECONDS, "--json"]);

    expect(result.exitCode).toBe(FAILURE);
    const report = JSON.parse(result.stdout) as { waiting: { online: string[]; pending: string[] } };
    expect(report.waiting).toEqual({ online: ["runner-1"], pending: ["runner-2"] });
    expect(result.stderr).toContain("Not online on GitHub after 1 seconds: runner-2");
  });
});
