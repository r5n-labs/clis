import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HydraConfig, RunnerEntry } from "../src/types";
import { CLI_PATH } from "./helpers/cli";
import {
  addDownload,
  addRunner,
  cleanupFleets,
  FAILURE,
  type Fleet,
  fixture,
  OLD_VERSION,
  REGISTRATION_TOKEN,
  run,
  SUCCESS,
  script,
  USAGE,
  VERSION,
} from "./helpers/runner-fleet";

const AGENT_ID = 77;
const WAIT_MS = 10_000;
const POLL_MS = 20;
const LOCKED_MODE = 0o000;
const OPEN_MODE = 0o755;

afterEach(cleanupFleets);

function records(f: Fleet): string[] {
  return (JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig).runners?.map((entry) => entry.id) ?? [];
}

function setRecord(f: Fleet, id: string, change: Partial<RunnerEntry>): void {
  const entry = f.config.runners?.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`Missing test runner ${id}`);
  Object.assign(entry, change);
  writeFileSync(f.configPath, JSON.stringify(f.config));
}

describe("runner safety", () => {
  test("update skips records without a registered runner, never recreates them and updates the rest", async () => {
    const f = fixture();
    addDownload(f.root);
    const missing = addRunner(f, "runner-1");
    rmSync(missing, { recursive: true });
    const outdated = addRunner(f, "runner-2");
    const unregistered = addRunner(f, "runner-3");
    rmSync(join(unregistered, ".runner"));
    const before = readdirSync(unregistered).sort();

    const result = await run(f, ["update", "--json"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(JSON.parse(result.stdout).skipped).toEqual([
      { id: "runner-1", profile: "default", reason: "not-registered" },
      { id: "runner-3", profile: "default", reason: "not-registered" },
    ]);
    expect(result.stderr).toContain("2 runner(s) were not updated: runner-1, runner-3");
    expect(readFileSync(join(outdated, "bin/Runner.Listener"), "utf8")).toBe(VERSION);
    expect(existsSync(missing)).toBe(false);
    expect(readdirSync(unregistered).sort()).toEqual(before);
  });

  test("a bare remove needs --yes off a terminal, and --dry-run lists the plan without changing anything", async () => {
    const f = fixture();
    addDownload(f.root);
    const first = addRunner(f, "runner-1");
    addRunner(f, "runner-2");
    const original = readFileSync(f.configPath, "utf8");

    const refused = await run(f, ["remove", "default"]);
    expect(refused.exitCode).toBe(USAGE);
    expect(refused.output).toContain('Removing every runner of profile "default" requires confirmation');
    expect(refused.output).toContain("Pass --yes to remove all 2");

    const preview = await run(f, ["remove", "default", "--dry-run", "--json"]);
    expect(preview.exitCode).toBe(SUCCESS);
    expect(JSON.parse(preview.stdout)).toEqual({
      dryRun: true,
      plan: [
        { directory: first, id: "runner-1", registered: true },
        { directory: join(f.profile.directory, "runner-2"), id: "runner-2", registered: true },
      ],
      profile: "default",
      removed: [],
    });
    expect(preview.stderr).not.toContain("would remove");
    const textPreview = await run(f, ["remove", "default", "--dry-run"]);
    expect(textPreview.exitCode).toBe(SUCCESS);
    expect(textPreview.output).toContain("would remove runner-1 · stop, deregister from GitHub and delete");

    expect((await run(f, ["remove", "default", "--dry-run", "--yes"])).exitCode).toBe(USAGE);
    expect(readFileSync(f.configPath, "utf8")).toBe(original);
    expect(existsSync(join(first, ".runner"))).toBe(true);
    expect(existsSync(join(f.root, "config-args"))).toBe(false);

    const named = await run(f, ["remove", "default", "runner-1"]);
    expect(named.exitCode).toBe(SUCCESS);
    expect(records(f)).toEqual(["runner-2"]);
  });

  test("remove keeps the record of a runner without .runner while GitHub still lists its registration", async () => {
    let listed = true;
    const f = fixture((request, url) =>
      request.method === "GET" && url.pathname === `/repos/example/repo/actions/runners/${AGENT_ID}` && listed
        ? Response.json({ busy: false, id: AGENT_ID, name: "runner-1", status: "offline" })
        : undefined,
    );
    addDownload(f.root);
    const directory = addRunner(f, "runner-1");
    setRecord(f, "runner-1", { agentId: AGENT_ID });
    rmSync(directory, { recursive: true });

    const refused = await run(f, ["remove", "default", "runner-1"]);

    expect(refused.exitCode).toBe(FAILURE);
    expect(refused.output).toContain(
      `Runner runner-1 has no .runner file here, but GitHub still lists it as id ${AGENT_ID}`,
    );
    expect(refused.output).toContain("run hydra cleanup --registrations");
    expect(records(f)).toEqual(["runner-1"]);

    listed = false;
    const dropped = await run(f, ["remove", "default", "runner-1"]);
    expect(dropped.exitCode).toBe(SUCCESS);
    expect(records(f)).toEqual([]);
  });

  test("runner commands refuse a record whose directory is no longer under its profile's directory", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = addRunner(f, "runner-1");
    f.profile.directory = join(f.root, "moved");
    writeFileSync(f.configPath, JSON.stringify(f.config));
    const original = readFileSync(f.configPath, "utf8");

    const stopped = await run(f, ["stop", "default"]);
    const removed = await run(f, ["remove", "default", "runner-1"]);

    for (const result of [stopped, removed]) {
      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain(`Runner runner-1 is recorded in ${directory}`);
    }
    expect(readFileSync(f.configPath, "utf8")).toBe(original);
    expect(existsSync(join(directory, ".runner"))).toBe(true);
  });

  test("init --force keeps the existing profile's runners directory, so its runners stay reachable", async () => {
    const f = fixture();
    addDownload(f.root);
    f.profile.directory = join(f.root, "custom");
    f.config.profiles = { fleet: f.profile };
    f.config.defaultProfile = "fleet";
    writeFileSync(f.configPath, JSON.stringify(f.config));
    addRunner(f, "runner-1", "fleet");

    const result = await run(f, [
      "init",
      "https://github.com/example/repo",
      "--profile",
      "fleet",
      "--force",
      "--runners",
      "3",
    ]);
    const stopped = await run(f, ["stop", "fleet"]);

    expect(result.exitCode).toBe(SUCCESS);
    const saved = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    expect(Object.keys(saved.profiles)).toEqual(["fleet"]);
    expect(saved.profiles.fleet?.directory).toBe(join(f.root, "custom"));
    expect(saved.profiles.fleet?.numberOfMachines).toBe(3);
    expect(records(f)).toEqual(["runner-1"]);
    expect(stopped.exitCode).toBe(SUCCESS);
  });

  test.each([" ", "../escape", "a/b", ".hidden"])(
    "init rejects the runner name prefix %j without writing config",
    async (name) => {
      const f = fixture();
      const original = readFileSync(f.configPath, "utf8");

      const result = await run(f, ["init", "https://github.com/owner/repo", "--profile", "new", "--name", name]);

      expect(result.exitCode).toBe(USAGE);
      expect(result.output).toContain("Runner name prefix must start with a letter or digit");
      expect(readFileSync(f.configPath, "utf8")).toBe(original);
    },
  );

  test("the config loader refuses a stored name prefix or runner id that would leave the runners directory", async () => {
    const f = fixture();
    addDownload(f.root);
    addRunner(f, "runner-1");
    setRecord(f, "runner-1", { id: "../runner-1" });

    const result = await run(f, ["status"]);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain("runners[0].id must be a runner id without path separators");
  });

  test("start --create keeps runner records that another command wrote while it was registering", async () => {
    const f = fixture();
    const shared = addDownload(f.root);
    const configScript = join(shared, "config.sh");
    const source = readFileSync(configScript, "utf8");
    rmSync(configScript);
    writeFileSync(
      configScript,
      source.replace("#!/bin/sh\n", '#!/bin/sh\nwhile [ ! -f "$HYDRA_TEST_ROOT/release" ]; do sleep 0.05; done\n'),
      { mode: 0o755 },
    );
    const create = Bun.spawn([process.execPath, CLI_PATH, "start", "default", "--create", "--count", "1"], {
      cwd: f.root,
      env: {
        ...process.env,
        HOME: join(f.root, "user"),
        HYDRA_GITHUB_API_URL: f.api.url,
        HYDRA_HOME: join(f.root, ".hydra"),
        HYDRA_TEST_ROOT: f.root,
        PATH: `${f.bin}:${process.env.PATH}`,
      },
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
    });
    const deadline = Date.now() + WAIT_MS;
    while (!existsSync(join(f.profile.directory, "runner-1", "config.sh"))) {
      if (Date.now() >= deadline) throw new Error("create did not reach registration");
      await Bun.sleep(POLL_MS);
    }
    const concurrent = addRunner(f, "elsewhere-1", "default", VERSION);
    script(join(concurrent, "run.sh"), "#!/bin/sh\nwhile true; do sleep 1; done\n");
    writeFileSync(join(f.root, "release"), "");

    expect(await create.exited).toBe(SUCCESS);
    expect(records(f).sort()).toEqual(["elsewhere-1", "runner-1"]);
    expect(existsSync(concurrent)).toBe(true);
  });
});

describe("shared version cleanup", () => {
  const OLDEST_VERSION = "1.2.1";

  function versions(f: Fleet): string[] {
    return readdirSync(join(f.root, ".hydra/shared/github")).sort();
  }

  test("keeps a version that a runner directory not yet recorded still links to", async () => {
    const f = fixture();
    for (const version of [OLDEST_VERSION, OLD_VERSION, VERSION]) addDownload(f.root, version);
    addRunner(f, "runner-1", "default", OLD_VERSION);
    f.config.runners = [];
    writeFileSync(f.configPath, JSON.stringify(f.config));

    const result = await run(f, ["cleanup", "--shared", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout).report.shared).toEqual({
      freedBytes: expect.any(Number),
      removed: 1,
      skipped: [],
    });
    expect(versions(f)).toEqual([OLD_VERSION, VERSION]);
  });

  test("keeps every version and exits 1 when a runners directory cannot be read", async () => {
    const f = fixture();
    for (const version of [OLDEST_VERSION, OLD_VERSION, VERSION]) addDownload(f.root, version);
    addRunner(f, "runner-1", "default", OLD_VERSION);
    chmodSync(f.profile.directory, LOCKED_MODE);

    try {
      const result = await run(f, ["cleanup", "--shared", "--json"]);

      expect(result.exitCode).toBe(FAILURE);
      expect(JSON.parse(result.stdout).report.shared.error).toContain(`cannot read ${f.profile.directory}: EACCES`);
      expect(result.stderr).toContain("Kept every runner version");
      expect(versions(f)).toEqual([OLDEST_VERSION, OLD_VERSION, VERSION]);
    } finally {
      chmodSync(f.profile.directory, OPEN_MODE);
    }
  });
});

describe("runner subprocess failures", () => {
  test("a failed registration names the runner, its URL and config.sh's last output, without the token", async () => {
    const f = fixture();
    const shared = addDownload(f.root);
    script(
      join(shared, "config.sh"),
      '#!/bin/sh\necho "token $ACTIONS_RUNNER_INPUT_TOKEN was refused" >&2\necho "Http response code: Forbidden" >&2\nexit 1\n',
    );

    const result = await run(f, ["start", "default", "--create", "--count", "1", "--json"]);

    expect(result.exitCode).toBe(FAILURE);
    const { created, failed } = (
      JSON.parse(result.stdout) as {
        create: { created: string[]; failed: { _tag: string; hint: string; id: string; message: string }[] };
      }
    ).create;
    const [error] = failed;
    expect(created).toEqual([]);
    expect(failed).toHaveLength(1);
    expect(error?._tag).toBe("RunnerRegistrationFailed");
    expect(error?.id).toBe("runner-1");
    expect(error?.message).toBe("Failed to register runner runner-1 with https://github.com/example/repo");
    expect(error?.hint).toContain("token [redacted] was refused\nHttp response code: Forbidden");
    expect(error?.hint).toContain("The partial runner directory was removed");
    expect(result.output).not.toContain(REGISTRATION_TOKEN);
    expect(existsSync(join(f.profile.directory, "runner-1"))).toBe(false);
    expect(records(f)).toEqual([]);
  });
});
