import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { HydraConfig, RunnerEntry } from "../src/types";
import {
  APP_TOKEN,
  addDownload,
  addRunner,
  COMPLETED_HOOK_KEY,
  cleanupFleets,
  EXECUTABLE_MODE,
  fixture,
  GH_TOKEN,
  hookLines,
  INSTALLATION_ID,
  OLD_VERSION,
  provider,
  REGISTRATION_TOKEN,
  REMOVAL_TOKEN,
  run,
  STARTED_HOOK_KEY,
  SUCCESS,
  script,
  startedHook,
  VERSION,
} from "./helpers/runner-fleet";

const PRIVATE_KEY_MODE = 0o600;
const TEST_TIMEOUT_MS = 5_000;
const POLL_MS = 10;
const COUNT_ERROR = "Runner count must be a positive safe integer";
const STORED_COUNT_ERROR = "profiles.default.numberOfMachines must be a positive safe integer";

afterEach(cleanupFleets);

async function packRunnerArchive(root: string): Promise<string> {
  const shared = addDownload(root);
  const packed = Bun.spawn(["tar", "czf", join(root, "runner.tar.gz"), "-C", shared, "."]);
  expect(await packed.exited).toBe(SUCCESS);
  rmSync(shared, { recursive: true });
  mkdirSync(shared);
  return shared;
}

describe("runner lifecycle", () => {
  test.each(["github/fleet", "notgithub/fleet"])(
    "reads the terminal version beneath %s even for a dangling link",
    async (ancestor) => {
      const f = fixture();
      const directory = join(f.profile.directory, "runner-1");
      mkdirSync(directory, { recursive: true });
      symlinkSync(
        join(f.root, ancestor, ".hydra/shared/github", OLD_VERSION, "externals"),
        join(directory, "externals"),
      );

      expect(await provider(f).currentVersion("runner-1")).toBe(OLD_VERSION);
    },
  );

  test.each([
    { argv: ["init", "https://github.com/owner/repo", "--profile", "new", "--runners=2.5"], error: COUNT_ERROR },
    {
      argv: ["init", "https://github.com/owner/repo", "--profile", "new", "--runners=9007199254740992"],
      error: COUNT_ERROR,
    },
    { argv: ["start", "default", "--create", "--count", "2junk"], error: 'Invalid number for --count: "2junk"' },
    { argv: ["start", "default", "--create", "--count", "2.5"], error: COUNT_ERROR },
    { argv: ["start", "default", "--create", "--count", ""], error: 'Invalid number for --count: ""' },
    { argv: ["start", "default", "--create", "--count", "0"], error: COUNT_ERROR },
    { argv: ["start", "default", "--create", "--count", "9007199254740992"], error: COUNT_ERROR },
    { argv: ["start", "--create"], error: STORED_COUNT_ERROR, storedCount: 2.5 },
    { argv: ["start", "--create"], error: STORED_COUNT_ERROR, storedCount: 9007199254740992 },
    { argv: ["start", "--create"], error: STORED_COUNT_ERROR, storedCount: "two" },
    { argv: ["profile"], error: STORED_COUNT_ERROR, storedCount: "two" },
  ])("rejects invalid runner counts before config or provider effects: %j", async ({ argv, error, storedCount }) => {
    const f = fixture();
    if (storedCount !== undefined) Object.assign(f.profile, { numberOfMachines: storedCount });
    const original = JSON.stringify(f.config);
    writeFileSync(f.configPath, original);
    script(join(f.bin, "gh"), '#!/bin/sh\ntouch "$HYDRA_TEST_ROOT/provider-called"\nexit 1\n');

    const result = await run(f, argv);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain(error);
    expect(readFileSync(f.configPath, "utf8")).toBe(original);
    expect(existsSync(join(f.root, "provider-called"))).toBe(false);
    expect(existsSync(join(f.root, ".hydra/shared"))).toBe(false);
    expect(existsSync(join(f.root, ".hydra/runners"))).toBe(false);
    expect(existsSync(f.profile.directory)).toBe(false);
  });

  test.each([
    { name: "__proto__", fresh: true },
    { name: "__proto__", fresh: false },
    { name: "constructor", fresh: false },
    { name: "toString", fresh: false },
  ])("roundtrips an own profile name through real init/default/remove: %j", async ({ name, fresh }) => {
    const f = fixture();
    if (fresh) rmSync(f.configPath);
    const argv = ["init", "https://github.com/owner/repo", "--profile", name];

    expect((await run(f, argv)).exitCode).toBe(SUCCESS);
    const initial = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    expect(Object.hasOwn(initial.profiles, name)).toBe(true);
    expect(initial.profiles[name]?.url).toBe("https://github.com/owner/repo");
    expect((await run(f, argv)).output).toContain("already exists");
    expect((await run(f, [...argv, "--force"])).exitCode).toBe(SUCCESS);
    expect((await run(f, ["profile", name, "--default"])).exitCode).toBe(SUCCESS);
    expect(JSON.parse(readFileSync(f.configPath, "utf8")).defaultProfile).toBe(name);
    expect((await run(f, ["profile", name, "--remove", "--yes"])).exitCode).toBe(SUCCESS);
    const final = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    expect(Object.hasOwn(final.profiles, name)).toBe(false);
    expect(final.defaultProfile).toBe(fresh ? undefined : "default");
  });

  test.each(["__proto__", "constructor", "toString"])(
    "rejects inherited absent profile %s without changing config",
    async (name) => {
      const f = fixture();
      const original = readFileSync(f.configPath, "utf8");

      const result = await run(f, ["profile", name, "--default"]);

      expect(result.exitCode).not.toBe(SUCCESS);
      expect(result.output).toContain(`Profile "${name}" not found`);
      expect(readFileSync(f.configPath, "utf8")).toBe(original);
    },
  );

  test("preserves completed registrations and retries a failed batch without stale directories", async () => {
    const f = fixture();
    addDownload(f.root);

    const failed = await run(f, ["start", "default", "--create", "--count", "2"], { HYDRA_FAIL_ID: "runner-2" });

    expect(failed.exitCode).not.toBe(SUCCESS);
    expect(failed.output).toContain("Failed to register runner runner-2 with https://github.com/example/repo");
    expect(failed.output).toContain("registration service unavailable");
    expect(JSON.parse(readFileSync(f.configPath, "utf8")).runners.map((entry: RunnerEntry) => entry.id)).toEqual([
      "runner-1",
    ]);
    expect(existsSync(join(f.profile.directory, "runner-2"))).toBe(false);
    expect(readFileSync(join(f.root, "config-args"), "utf8")).toContain("--disableupdate");

    const retried = await run(f, ["start", "default", "--create", "--count", "2"]);
    expect(retried.exitCode).toBe(SUCCESS);
    expect(JSON.parse(readFileSync(f.configPath, "utf8")).runners).toHaveLength(2);
  });

  test("keeps failed deregistrations recoverable and records completed removals immediately", async () => {
    const f = fixture();
    addDownload(f.root);
    addRunner(f, "runner-1");
    const failedDirectory = addRunner(f, "runner-2");

    const result = await run(f, ["remove", "default", "--yes"], { HYDRA_FAIL_ID: "runner-2" });

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain("registration service unavailable");
    expect(JSON.parse(readFileSync(f.configPath, "utf8")).runners.map((entry: RunnerEntry) => entry.id)).toEqual([
      "runner-2",
    ]);
    expect(existsSync(join(failedDirectory, ".runner"))).toBe(true);
    expect(existsSync(join(f.profile.directory, "runner-1"))).toBe(false);
  });

  test("records a partial registration that leaves runner metadata so removal can recover it", async () => {
    const f = fixture();
    addDownload(f.root);

    const result = await run(f, ["start", "default", "--create", "--count", "1"], {
      HYDRA_FAIL_AFTER_REGISTRATION: "true",
    });

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(JSON.parse(readFileSync(f.configPath, "utf8")).runners.map((entry: RunnerEntry) => entry.id)).toEqual([
      "runner-1",
    ]);
    expect(existsSync(join(f.profile.directory, "runner-1/.runner"))).toBe(true);
    expect((await run(f, ["remove", "default", "--yes"])).exitCode).toBe(SUCCESS);
    expect(JSON.parse(readFileSync(f.configPath, "utf8")).runners).toEqual([]);
  });

  test("updates stale runners in every profile when the first runner is already current", async () => {
    const f = fixture();
    addDownload(f.root);
    addDownload(f.root, OLD_VERSION);
    f.config.profiles.secondary = { ...f.profile, directory: join(f.root, "secondary"), name: "other" };
    addRunner(f, "runner-1", "default", VERSION);
    const sameProfile = addRunner(f, "runner-2");
    const otherProfile = addRunner(f, "other-1", "secondary");
    script(join(f.bin, "gh"), `#!/bin/sh\necho "$*" >> "$HYDRA_TEST_ROOT/gh-calls"\necho ${GH_TOKEN}\n`);

    const result = await run(f, ["update"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(result.output).toContain("2 runner(s)");
    expect(readFileSync(join(f.root, "gh-calls"), "utf8")).toBe("auth token --hostname github.com\n");
    expect(f.api.requests.map(({ path }) => path)).toEqual([
      "/repos/actions/runner/releases/latest",
      "/repos/actions/runner/releases/latest",
    ]);
    expect(readFileSync(join(sameProfile, "bin/Runner.Listener"), "utf8")).toBe(VERSION);
    expect(readFileSync(join(otherProfile, "bin/Runner.Listener"), "utf8")).toBe(VERSION);
  });

  test("hands registration and removal tokens to config.sh in its environment, never on its command line", async () => {
    const f = fixture();
    addDownload(f.root);

    expect((await run(f, ["start", "default", "--create", "--count", "1"])).exitCode).toBe(SUCCESS);
    expect((await run(f, ["remove", "default", "--yes"])).exitCode).toBe(SUCCESS);

    const argv = readFileSync(join(f.root, "config-args"), "utf8");
    expect(argv).not.toContain("--token");
    expect(argv).not.toContain("secret");
    expect(readFileSync(join(f.root, "config-tokens"), "utf8")).toBe(`${REGISTRATION_TOKEN}\n${REMOVAL_TOKEN}\n`);
    expect(f.api.requests.map(({ authorization, method, path }) => `${method} ${path} ${authorization}`)).toEqual([
      `GET /repos/actions/runner/releases/latest Bearer ${GH_TOKEN}`,
      `POST /repos/example/repo/actions/runners/registration-token Bearer ${GH_TOKEN}`,
      `POST /repos/example/repo/actions/runners/remove-token Bearer ${GH_TOKEN}`,
    ]);
  });

  test("registers with an installation token when the credentials name a GitHub App", async () => {
    const f = fixture();
    addDownload(f.root);
    const keyPath = join(f.root, "app.pem");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    writeFileSync(keyPath, privateKey.export({ format: "pem", type: "pkcs1" }), { mode: PRIVATE_KEY_MODE });
    const credentials = { appId: 7, installationId: INSTALLATION_ID, mode: "app", privateKeyPath: keyPath } as const;
    writeFileSync(f.configPath, JSON.stringify({ ...f.config, credentials }));
    script(join(f.bin, "gh"), '#!/bin/sh\ntouch "$HYDRA_TEST_ROOT/gh-called"\nexit 1\n');

    expect((await run(f, ["start", "default", "--create", "--count", "1"])).exitCode).toBe(SUCCESS);

    expect(existsSync(join(f.root, "gh-called"))).toBe(false);
    expect(readFileSync(join(f.root, "config-tokens"), "utf8")).toBe(`${REGISTRATION_TOKEN}\n`);
    expect(f.api.requests.map(({ path }) => path)).toEqual([
      `/app/installations/${INSTALLATION_ID}/access_tokens`,
      "/repos/actions/runner/releases/latest",
      "/repos/example/repo/actions/runners/registration-token",
    ]);
    expect(f.api.requests.slice(1).every(({ authorization }) => authorization === `Bearer ${APP_TOKEN}`)).toBe(true);
  });

  test.each([
    {
      expected: ["gh auth token failed for github.com: not logged in", "Run gh auth login"],
      gh: '#!/bin/sh\necho "not logged in" >&2\nexit 1\n',
      url: "https://github.com/example/repo",
    },
    {
      expected: [
        "Mint a runner registration token for example/refused failed: POST /repos/example/refused/actions/runners/registration-token returned 403 (Resource not accessible by integration)",
        "gh needs admin access to the repository",
      ],
      url: "https://github.com/example/refused",
    },
  ])("explains why GitHub refused to mint a registration token: $url", async ({ expected, gh, url }) => {
    const f = fixture();
    addDownload(f.root);
    f.profile.url = url;
    writeFileSync(f.configPath, JSON.stringify(f.config));
    if (gh) script(join(f.bin, "gh"), gh);

    const result = await run(f, ["start", "default", "--create", "--count", "1"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    for (const text of expected) expect(result.output).toContain(text);
    expect(existsSync(join(f.profile.directory, "runner-1"))).toBe(false);
    expect(existsSync(join(f.root, "config-args"))).toBe(false);
  });

  test("keeps a running runner when the App cannot mint the token to remove it", async () => {
    const f = fixture();
    const shared = addDownload(f.root);
    const directory = addRunner(f, "runner-1", "default", VERSION);
    writeFileSync(join(directory, "run.sh"), readFileSync(join(shared, "run.sh")), { mode: EXECUTABLE_MODE });
    const keyPath = join(f.root, "app.pem");
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    writeFileSync(keyPath, privateKey.export({ format: "pem", type: "pkcs1" }), { mode: PRIVATE_KEY_MODE });
    const installationId = INSTALLATION_ID + 1;
    const credentials = { appId: 7, installationId, mode: "app", privateKeyPath: keyPath } as const;
    writeFileSync(f.configPath, JSON.stringify({ ...f.config, credentials }));
    const runners = provider(f);
    await runners.start(["runner-1"]);
    try {
      const deadline = Date.now() + TEST_TIMEOUT_MS;
      while (!existsSync(join(directory, "started"))) {
        if (Date.now() >= deadline) throw new Error("Runner fixture did not start");
        await Bun.sleep(POLL_MS);
      }
      const pid = Number(readFileSync(join(directory, ".pid"), "utf8"));

      const result = await run(f, ["remove", "default", "runner-1"]);

      expect(result.exitCode).not.toBe(SUCCESS);
      expect(result.output).toContain(
        `Mint an installation token for GitHub App 7 failed: POST /app/installations/${installationId}/access_tokens returned 401`,
      );
      expect(result.output).toContain("Check the GitHub App's id, installation id and private key in credentials");
      expect(result.output).not.toContain("Administration");
      expect(() => process.kill(pid, SUCCESS)).not.toThrow();
      expect(existsSync(join(directory, ".runner"))).toBe(true);
      expect(existsSync(join(f.root, "config-args"))).toBe(false);
    } finally {
      await runners.stop(["runner-1"]);
    }
  });

  test("init enables both job hooks for new profiles", async () => {
    const f = fixture();

    expect((await run(f, ["init", "https://github.com/owner/repo", "--profile", "new"])).exitCode).toBe(SUCCESS);

    const config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    expect(config.profiles.new?.jobHooks).toEqual({
      dns: {
        enabled: true,
        hosts: [
          "github.com",
          "api.github.com",
          "objects.githubusercontent.com",
          "pipelines.actions.githubusercontent.com",
        ],
        timeoutSeconds: 120,
      },
      workspaceCleanup: { enabled: true, keepToolCache: true },
    });
  });

  test("writes both job hooks on register and keeps .env stable across updates", async () => {
    const f = fixture();
    addDownload(f.root);
    f.profile.jobHooks = { dns: { hosts: ["example.test"], timeoutSeconds: 7 }, workspaceCleanup: { enabled: true } };
    writeFileSync(f.configPath, JSON.stringify(f.config));

    expect((await run(f, ["start", "default", "--create", "--count", "1"])).exitCode).toBe(SUCCESS);
    const created = join(f.profile.directory, "runner-1");
    const createdEnv = `LANG=C.UTF-8\n${hookLines(created)}`;
    expect(readFileSync(join(created, ".env"), "utf8")).toBe(createdEnv);
    const script = readFileSync(startedHook(created), "utf8");
    expect(script).toContain("hosts=('example.test')\ntimeout_seconds=7\n");

    const stale = addRunner(f, "runner-2");
    writeFileSync(
      join(stale, ".env"),
      `LANG=C.UTF-8\n${STARTED_HOOK_KEY}=/opt/custom.sh\nhttps_proxy=http://proxy:3128\n`,
    );
    const current = addRunner(f, "runner-3", "default", VERSION);
    const firstUpdate = await run(f, ["update"]);

    expect(firstUpdate.exitCode).toBe(SUCCESS);
    expect(firstUpdate.output).toContain("Updated 1 runner(s).");
    expect(firstUpdate.output).toContain("Refreshed job hooks on 1 runner(s).");
    expect(firstUpdate.output).not.toContain("hydra stop");
    expect(readFileSync(join(stale, ".env"), "utf8")).toBe(
      `LANG=C.UTF-8\n${STARTED_HOOK_KEY}=${startedHook(stale)}\nhttps_proxy=http://proxy:3128\n${COMPLETED_HOOK_KEY}=${join(stale, "hydra-hooks/job-completed.sh")}\n`,
    );
    expect(readFileSync(join(current, ".env"), "utf8")).toBe(hookLines(current));
    expect(readFileSync(startedHook(current), "utf8")).toBe(script);

    const envs = [created, stale, current].map((directory) => readFileSync(join(directory, ".env"), "utf8"));
    const secondUpdate = await run(f, ["update"]);

    expect(secondUpdate.exitCode).toBe(SUCCESS);
    expect(secondUpdate.output).toContain("All runners are already on the latest version.");
    expect(secondUpdate.output).not.toContain("Refreshed");
    expect([created, stale, current].map((directory) => readFileSync(join(directory, ".env"), "utf8"))).toEqual(envs);
    expect(envs[0]).toBe(createdEnv);
  });

  test("disabling the DNS hook drops only Hydra's .env line and leaves a no-op script behind", async () => {
    const f = fixture();
    addDownload(f.root);
    expect((await run(f, ["start", "default", "--create", "--count", "1"])).exitCode).toBe(SUCCESS);
    const managed = join(f.profile.directory, "runner-1");
    f.config = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    const profile = f.config.profiles.default;
    if (!profile) throw new Error("Missing test profile default");
    profile.jobHooks = { dns: { enabled: false } };
    const foreign = addRunner(f, "runner-2", "default", VERSION);
    writeFileSync(join(foreign, ".env"), `${STARTED_HOOK_KEY}=/opt/custom.sh\n`);

    const result = await run(f, ["update"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(readFileSync(join(managed, ".env"), "utf8")).toBe("LANG=C.UTF-8\n");
    expect(readFileSync(join(foreign, ".env"), "utf8")).toBe(`${STARTED_HOOK_KEY}=/opt/custom.sh\n`);
    expect(existsSync(join(foreign, "hydra-hooks"))).toBe(false);
    const leftover = Bun.spawn(["/bin/bash", "-e", startedHook(managed)], { stderr: "pipe", stdout: "pipe" });
    expect(await leftover.exited).toBe(SUCCESS);
    expect(await new Response(leftover.stdout).text()).toBe("");
  });

  test("rejects invalid job hook settings before contacting GitHub or touching runners", async () => {
    const f = fixture();
    addDownload(f.root);
    const directory = addRunner(f, "runner-1");
    f.profile.jobHooks = { dns: { hosts: [] } };
    writeFileSync(f.configPath, JSON.stringify(f.config));
    script(join(f.bin, "gh"), '#!/bin/sh\ntouch "$HYDRA_TEST_ROOT/provider-called"\nexit 1\n');

    const result = await run(f, ["update"]);

    expect(result.exitCode).not.toBe(SUCCESS);
    expect(result.output).toContain("Invalid jobHooks.dns.hosts");
    expect(existsSync(join(f.root, "provider-called"))).toBe(false);
    expect(readFileSync(join(directory, "bin/Runner.Listener"), "utf8")).toBe(OLD_VERSION);
    expect(existsSync(join(directory, ".env"))).toBe(false);
  });

  test("profile removal preserves its failed runner and can finish on a later attempt", async () => {
    const f = fixture();
    addDownload(f.root);
    addRunner(f, "runner-1");
    addRunner(f, "runner-2");

    const unconfirmed = await run(f, ["profile", "--remove", "default"]);
    expect(unconfirmed.exitCode).not.toBe(SUCCESS);
    expect(unconfirmed.output).toContain("Runner removal requires confirmation");
    expect(unconfirmed.output).toContain("Pass --yes to remove the profile and its runners without a prompt");
    const failed = await run(f, ["profile", "--remove", "default", "--yes"], { HYDRA_FAIL_ID: "runner-2" });
    expect(failed.exitCode).not.toBe(SUCCESS);
    const remaining = JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig;
    expect(remaining.runners?.map((entry) => entry.id)).toEqual(["runner-2"]);
    expect(remaining.profiles.default).toBeDefined();

    const retried = await run(f, ["profile", "--remove", "default", "--yes"]);
    expect(retried.exitCode).toBe(SUCCESS);
    expect(JSON.parse(readFileSync(f.configPath, "utf8"))).toEqual({ profiles: {}, runners: [] });
  });

  test("failed downloads leave no reusable cache and a later attempt recovers", async () => {
    const f = fixture();
    await packRunnerArchive(f.root);
    script(join(f.bin, "curl"), "#!/bin/sh\necho 'curl: (22) The requested URL returned error: 404' >&2\nexit 22\n");

    const failed = await run(f, ["start", "default", "--create", "--count", "1"]);

    expect(failed.exitCode).not.toBe(SUCCESS);
    expect(failed.output).toContain(`Download actions/runner v${VERSION} from https://github.com/actions/runner`);
    expect(failed.output).toContain("The requested URL returned error: 404");
    expect(readdirSync(join(f.root, ".hydra/shared/github"))).toEqual([VERSION]);
    script(
      join(f.bin, "curl"),
      '#!/bin/sh\nwhile [ "$1" != -o ]; do shift; done\nshift\ncp "$HYDRA_TEST_ROOT/runner.tar.gz" "$1"\n',
    );
    const retried = await run(f, ["start", "default", "--create", "--count", "1"]);
    expect(retried.exitCode).toBe(SUCCESS);
    expect(existsSync(join(f.profile.directory, "runner-1/.runner"))).toBe(true);
  });

  test("stops only the selected detached runner and leaves neighbouring runner IDs alive", async () => {
    const f = fixture();
    const shared = addDownload(f.root);
    const ids = ["runner-1", "runner-10"];
    for (const id of ids) {
      const directory = join(f.profile.directory, id);
      mkdirSync(directory, { recursive: true });
      writeFileSync(join(directory, ".runner"), JSON.stringify({ agentName: id, gitHubUrl: f.profile.url }));
      writeFileSync(join(directory, "run.sh"), readFileSync(join(shared, "run.sh")));
    }
    const runners = provider(f);
    await runners.start(ids);
    try {
      const deadline = Date.now() + TEST_TIMEOUT_MS;
      while (!ids.every((id) => existsSync(join(f.profile.directory, id, "started")))) {
        if (Date.now() >= deadline) throw new Error("Runner fixture did not start");
        await Bun.sleep(POLL_MS);
      }
      const targetPid = Number(readFileSync(join(f.profile.directory, "runner-1/.pid"), "utf8"));
      const neighbourPid = Number(readFileSync(join(f.profile.directory, "runner-10/.pid"), "utf8"));

      await runners.stop(["runner-1"]);

      expect(() => process.kill(targetPid, SUCCESS)).toThrow();
      expect(() => process.kill(neighbourPid, SUCCESS)).not.toThrow();
      expect(existsSync(join(f.profile.directory, "runner-1/.pid"))).toBe(false);
    } finally {
      await runners.stop(ids);
    }
  });

  test("concurrent downloads publish one complete version and discard their staging directories", async () => {
    const f = fixture();
    const shared = await packRunnerArchive(f.root);
    script(
      join(f.bin, "curl"),
      `#!/bin/sh
touch "$HYDRA_TEST_ROOT/ready-$HYDRA_DOWNLOAD_WORKER"
while [ ! -f "$HYDRA_TEST_ROOT/ready-1" ] || [ ! -f "$HYDRA_TEST_ROOT/ready-2" ]; do sleep 0.01; done
while [ "$1" != -o ]; do shift; done
shift
cp "$HYDRA_TEST_ROOT/runner.tar.gz" "$1"
`,
    );
    const modulePath = resolve(import.meta.dir, "../src/providers/GitHubRunnerProvider.ts");
    const githubPath = resolve(import.meta.dir, "../src/github/index.ts");
    const source = `import { GitHubRunnerProvider } from ${JSON.stringify(modulePath)}; import { connectGitHub } from ${JSON.stringify(githubPath)}; await new GitHubRunnerProvider(${JSON.stringify(f.profile)}, ${JSON.stringify(join(f.root, ".hydra/shared"))}, connectGitHub(undefined, process.env)).download();`;
    const workers = ["1", "2"].map((worker) =>
      Bun.spawn([process.execPath, "--eval", source], {
        cwd: f.root,
        env: {
          ...process.env,
          HYDRA_DOWNLOAD_WORKER: worker,
          HYDRA_GITHUB_API_URL: f.api.url,
          HYDRA_TEST_ROOT: f.root,
          PATH: `${f.bin}:${process.env.PATH}`,
        },
        stderr: "pipe",
        stdout: "pipe",
      }),
    );
    try {
      const results = await Promise.all(
        workers.map(async (worker) => ({
          exitCode: await worker.exited,
          stderr: await new Response(worker.stderr).text(),
        })),
      );
      expect(results).toEqual([
        { exitCode: SUCCESS, stderr: "" },
        { exitCode: SUCCESS, stderr: "" },
      ]);
      expect(readFileSync(join(shared, "bin/Runner.Listener"), "utf8")).toBe(VERSION);
      expect(readdirSync(join(f.root, ".hydra/shared"))).toEqual(["github"]);
    } finally {
      for (const worker of workers) worker.kill();
      await Promise.all(workers.map((worker) => worker.exited));
    }
  });
});
