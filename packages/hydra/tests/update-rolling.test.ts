import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  addDownload,
  addRunner,
  cleanupFleets,
  FAILURE,
  type Fleet,
  fixture,
  OLD_VERSION,
  run,
  SUCCESS,
  script,
  USAGE,
  VERSION,
} from "./helpers/runner-fleet";

const LOOPING_RUN = "#!/bin/sh\necho ready > started\nwhile true; do sleep 1; done\n";
const WAIT_TIMEOUT_SECONDS = "1";
const RUNNERS_PATH = "/repos/example/repo/actions/runners";
const spawned: string[] = [];

function runner(f: Fleet, id: string): string {
  const directory = addRunner(f, id);
  script(join(directory, "run.sh"), LOOPING_RUN);
  spawned.push(directory);
  return directory;
}

function listings(f: Fleet): number {
  return f.api.requests.filter(({ path }) => path.startsWith(RUNNERS_PATH)).length;
}

function version(directory: string): string {
  return readFileSync(join(directory, "bin/Runner.Listener"), "utf8");
}

function showing(names: readonly string[]): Parameters<typeof fixture>[0] {
  return (_request, url) =>
    url.pathname === RUNNERS_PATH
      ? Response.json({
          runners: names.map((name, index) => ({ busy: false, id: index + 1, name, status: "online" })),
          total_count: names.length,
        })
      : undefined;
}

function fleet(names: readonly string[], online: readonly string[]) {
  const f = fixture(showing(online));
  addDownload(f.root);
  addDownload(f.root, OLD_VERSION);
  return { directories: names.map((name) => runner(f, name)), f };
}

afterEach(async () => {
  for (const directory of spawned.splice(0)) {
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

describe("hydra update --batch --wait", () => {
  test("updates every runner in batches and checks GitHub after each batch", async () => {
    const names = ["runner-1", "runner-2", "runner-3"];
    const { directories, f } = fleet(names, names);
    expect((await run(f, ["start", "default"])).exitCode).toBe(SUCCESS);

    const result = await run(f, ["update", "--batch", "2", "--wait", "--json"]);
    const document = JSON.parse(result.stdout);

    expect(result.exitCode).toBe(SUCCESS);
    expect(document.updated.map((done: { id: string }) => done.id).sort()).toEqual(names);
    expect(document.halted).toBeUndefined();
    expect(directories.map(version)).toEqual([VERSION, VERSION, VERSION]);
    expect(listings(f)).toBe(2);
  });

  test("stops the rollout when a batch does not come back online, and leaves the rest on the old version", async () => {
    const names = ["runner-1", "runner-2", "runner-3"];
    const { directories, f } = fleet(names, []);
    expect((await run(f, ["start", "default"])).exitCode).toBe(SUCCESS);

    const result = await run(f, ["update", "--batch", "1", "--wait", "--timeout", WAIT_TIMEOUT_SECONDS]);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain("Rollout stopped");
    expect(result.output).toContain("runner-1");
    expect(directories.map(version)).toEqual([VERSION, OLD_VERSION, OLD_VERSION]);
  });

  test("reports the halted rollout in the result document", async () => {
    const names = ["runner-1", "runner-2"];
    const { f } = fleet(names, []);
    expect((await run(f, ["start", "default"])).exitCode).toBe(SUCCESS);

    const result = await run(f, ["update", "--wait", "--timeout", WAIT_TIMEOUT_SECONDS, "--json"]);
    const document = JSON.parse(result.stdout.slice(0, result.stdout.indexOf("\n}") + 2));

    expect(result.exitCode).toBe(FAILURE);
    expect(document.halted).toMatchObject({ pending: ["runner-1"], profile: "default" });
    expect(document.skipped).toEqual([{ id: "runner-2", profile: "default", reason: "rollout-halted" }]);
  });

  test("does not ask GitHub about runners without --wait", async () => {
    const names = ["runner-1", "runner-2"];
    const { directories, f } = fleet(names, []);
    expect((await run(f, ["start", "default"])).exitCode).toBe(SUCCESS);

    const result = await run(f, ["update", "--batch", "2"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(directories.map(version)).toEqual([VERSION, VERSION]);
    expect(listings(f)).toBe(0);
  });

  test("does not wait for runners that were stopped, since they are not restarted", async () => {
    const { directories, f } = fleet(["runner-1"], []);

    const result = await run(f, ["update", "--wait", "--timeout", WAIT_TIMEOUT_SECONDS]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(version(directories[0] ?? "")).toBe(VERSION);
    expect(listings(f)).toBe(0);
  });

  test.each([
    ["--batch=0", "--batch must be a positive whole number"],
    ["--batch=1.5", "--batch must be a positive whole number"],
    ["--timeout=0", "--timeout must be a positive whole number"],
  ])("refuses %s", async (flag, message) => {
    const { f } = fleet(["runner-1"], []);

    const result = await run(f, ["update", flag]);

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain(message);
  });
});
