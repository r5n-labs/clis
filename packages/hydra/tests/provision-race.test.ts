import { afterEach, describe, expect, test } from "bun:test";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { API_URL_ENV, connectGitHub } from "../src/github";
import { GitHubRunnerProvider } from "../src/providers/GitHubRunnerProvider";
import type { CreateOptions } from "../src/providers/types";
import type { HydraConfig } from "../src/types";
import { CLI_PATH, type HydraEnv, runHydra } from "./helpers/cli";
import {
  addDownload,
  cleanupFleets,
  EXECUTABLE_MODE,
  FAILURE,
  type Fleet,
  fixture,
  INSTALLATION_ID,
  run,
  SUCCESS,
} from "./helpers/runner-fleet";

const APP_ID = 7;
const PRIVATE_KEY_MODE = 0o600;
const RSA_MODULUS_LENGTH = 2048;
const RUNNER_ID = "runner-1";
const TEST_TIMEOUT_MS = 30_000;
const PROVIDER_MODULE = join(import.meta.dir, "../src/providers/GitHubRunnerProvider.ts");

afterEach(cleanupFleets);

type Gate = { open: () => void; wait: Promise<void> };

function gate(): Gate {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { open: resolve, wait: promise };
}

function heldRegistrationTokens(held: Gate) {
  return async (_request: Request, url: URL): Promise<undefined> => {
    if (url.pathname.endsWith("/registration-token")) await held.wait;
    return undefined;
  };
}

function appProvider(f: Fleet): GitHubRunnerProvider {
  const keyPath = join(f.root, "app.pem");
  if (!existsSync(keyPath)) {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: RSA_MODULUS_LENGTH });
    writeFileSync(keyPath, privateKey.export({ format: "pem", type: "pkcs1" }), { mode: PRIVATE_KEY_MODE });
  }
  const credentials = { appId: APP_ID, installationId: INSTALLATION_ID, mode: "app", privateKeyPath: keyPath } as const;
  const github = connectGitHub(credentials, { [API_URL_ENV]: f.api.url });
  return new GitHubRunnerProvider(f.profile, join(f.root, ".hydra/shared"), github);
}

function runnerDirectory(f: Fleet, id = RUNNER_ID): string {
  return join(f.profile.directory, id);
}

function records(f: Fleet): string[] {
  return (JSON.parse(readFileSync(f.configPath, "utf8")) as HydraConfig).runners?.map((entry) => entry.id) ?? [];
}

function registrations(f: Fleet): string[] {
  const path = join(f.root, "config-args");
  return existsSync(path) ? readFileSync(path, "utf8").split("\n").filter(Boolean) : [];
}

function observeDirectory(): { created: string[]; options: CreateOptions; removed: string[] } {
  const created: string[] = [];
  const removed: string[] = [];
  return {
    created,
    options: {
      onDirectoryCreated: (directory) => created.push(directory),
      onDirectoryRemoved: (directory) => removed.push(directory),
    },
    removed,
  };
}

function settle<T>(pending: Promise<T>): Promise<T | Error> {
  return pending.catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
}

describe("GitHubRunnerProvider.create", () => {
  test("claims the runner directory exclusively when two creates race", async () => {
    const held = gate();
    const f = fixture(heldRegistrationTokens(held));
    addDownload(f.root);
    const providers = [appProvider(f), appProvider(f)];
    for (const provider of providers) await provider.download();

    const outcomes = providers.map((provider) => settle(provider.create([RUNNER_ID])));
    try {
      const refused = await Promise.race(outcomes);
      expect(refused).toMatchObject({ _tag: "RunnerDirectoryExists" });
    } finally {
      held.open();
    }

    const settled = await Promise.all(outcomes);
    const created = settled.filter((outcome) => Array.isArray(outcome));
    expect(created).toHaveLength(1);
    expect(settled.filter((outcome) => outcome instanceof Error)).toHaveLength(1);
    const directory = runnerDirectory(f);
    expect(readFileSync(join(directory, "bin/Runner.Listener"), "utf8")).toBe("1.2.3");
    expect(existsSync(join(directory, "externals"))).toBe(true);
    expect(existsSync(join(directory, ".runner"))).toBe(true);
    expect(existsSync(join(directory, "config.sh"))).toBe(true);
  });

  describe("reports the directory it created", () => {
    test("once, and keeps the directory after a registration", async () => {
      const f = fixture();
      addDownload(f.root);
      const observed = observeDirectory();

      await appProvider(f).create([RUNNER_ID], observed.options);

      expect(observed.created).toEqual([runnerDirectory(f)]);
      expect(observed.removed).toEqual([]);
      expect(existsSync(join(runnerDirectory(f), ".runner"))).toBe(true);
    });

    test("once, and reports the removal when the registration token is refused", async () => {
      const f = fixture();
      addDownload(f.root);
      f.profile.url = "https://github.com/example/refused";
      const observed = observeDirectory();

      await expect(appProvider(f).create([RUNNER_ID], observed.options)).rejects.toThrow(
        "Resource not accessible by integration",
      );

      expect(observed.created).toEqual([runnerDirectory(f)]);
      expect(observed.removed).toEqual([runnerDirectory(f)]);
      expect(existsSync(runnerDirectory(f))).toBe(false);
    });

    test("once, and removes the directory when the creation callback throws", async () => {
      const f = fixture();
      addDownload(f.root);
      const removed: string[] = [];

      await expect(
        appProvider(f).create([RUNNER_ID], {
          onDirectoryCreated: () => {
            throw new Error("callback failed");
          },
          onDirectoryRemoved: (directory) => removed.push(directory),
        }),
      ).rejects.toThrow("callback failed");

      expect(removed).toEqual([runnerDirectory(f)]);
      expect(existsSync(runnerDirectory(f))).toBe(false);
      expect(registrations(f)).toEqual([]);
    });

    test("never, and leaves another invocation's directory alone when it already exists", async () => {
      const f = fixture();
      addDownload(f.root);
      const halfBuilt = runnerDirectory(f);
      mkdirSync(halfBuilt, { recursive: true });
      writeFileSync(join(halfBuilt, "partial"), "other invocation");
      const observed = observeDirectory();

      await expect(appProvider(f).create([RUNNER_ID], observed.options)).rejects.toMatchObject({
        _tag: "RunnerDirectoryExists",
      });

      expect(observed.created).toEqual([]);
      expect(observed.removed).toEqual([]);
      expect(readdirSync(halfBuilt)).toEqual(["partial"]);
    });

    test("never, when the id leaves the runners directory", async () => {
      const f = fixture();
      addDownload(f.root);
      const observed = observeDirectory();

      await expect(appProvider(f).create(["../escaped"], observed.options)).rejects.toMatchObject({
        _tag: "RunnerIdInvalid",
      });

      expect(observed.created).toEqual([]);
      expect(observed.removed).toEqual([]);
      expect(existsSync(join(f.root, "escaped"))).toBe(false);
    });
  });
});

describe("start --create", () => {
  const CREATE_ARGV = ["start", "default", "--create", "--count", "1"];

  function holdRegistration(f: Fleet): string {
    const shared = addDownload(f.root);
    const configScript = join(shared, "config.sh");
    const source = readFileSync(configScript, "utf8");
    rmSync(configScript);
    writeFileSync(
      configScript,
      source.replace("#!/bin/sh\n", '#!/bin/sh\nwhile [ ! -f "$HYDRA_TEST_ROOT/release" ]; do sleep 0.05; done\n'),
      { mode: EXECUTABLE_MODE },
    );
    return join(f.root, "release");
  }

  function createEnv(f: Fleet): HydraEnv {
    return {
      ...process.env,
      HOME: join(f.root, "user"),
      HYDRA_GITHUB_API_URL: f.api.url,
      HYDRA_HOME: join(f.root, ".hydra"),
      HYDRA_TEST_ROOT: f.root,
      NO_COLOR: "1",
      PATH: `${f.bin}:${process.env.PATH}`,
    };
  }

  function writePreload(f: Fleet, source: string): string {
    const preload = join(f.root, "preload.ts");
    writeFileSync(preload, `import { GitHubRunnerProvider } from ${JSON.stringify(PROVIDER_MODULE)};\n${source}`);
    return preload;
  }

  function spawnCreate(f: Fleet, preload: string): Bun.Subprocess<"ignore", "pipe", "pipe"> {
    return Bun.spawn([process.execPath, "--preload", preload, CLI_PATH, ...CREATE_ARGV], {
      cwd: f.root,
      env: createEnv(f),
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
    });
  }

  async function finish(invocation: Bun.Subprocess<"ignore", "pipe", "pipe">) {
    const [stderr, stdout, exitCode] = await Promise.all([
      new Response(invocation.stderr).text(),
      new Response(invocation.stdout).text(),
      invocation.exited,
    ]);
    return { exitCode, output: `${stdout}${stderr}` };
  }

  test("refuses a half-built runner directory without removing or recording it", async () => {
    const f = fixture();
    addDownload(f.root);
    const halfBuilt = runnerDirectory(f);
    mkdirSync(halfBuilt, { recursive: true });
    writeFileSync(join(halfBuilt, "partial"), "other invocation");

    const result = await run(f, CREATE_ARGV);

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain(`Runner directory already exists: ${halfBuilt}`);
    expect(readdirSync(halfBuilt)).toEqual(["partial"]);
    expect(records(f)).toEqual([]);
    expect(registrations(f)).toEqual([]);
  });

  test(
    "records the runner it registers when another invocation removed the half-built directory it saw",
    async () => {
      const f = fixture();
      addDownload(f.root);
      const halfBuilt = runnerDirectory(f);
      mkdirSync(halfBuilt, { recursive: true });
      writeFileSync(join(halfBuilt, "partial"), "other invocation");
      const preload = writePreload(
        f,
        `import { rmSync } from "node:fs";
const create = GitHubRunnerProvider.prototype.create;
GitHubRunnerProvider.prototype.create = function (...args) {
  rmSync(${JSON.stringify(halfBuilt)}, { force: true, recursive: true });
  return create.apply(this, args);
};
`,
      );

      const result = await runHydra(CREATE_ARGV, { bun: ["--preload", preload], cwd: f.root, env: createEnv(f) });

      expect(result.exitCode).toBe(SUCCESS);
      expect(registrations(f)).toHaveLength(1);
      expect(records(f)).toEqual([RUNNER_ID]);
      expect(existsSync(join(runnerDirectory(f), ".runner"))).toBe(true);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "does not record a runner that another invocation registered in the directory this one removed",
    async () => {
      const f = fixture();
      addDownload(f.root);
      f.profile.url = "https://github.com/example/refused";
      writeFileSync(f.configPath, JSON.stringify(f.config));
      const other = runnerDirectory(f);
      const preload = writePreload(
        f,
        `import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const create = GitHubRunnerProvider.prototype.create;
GitHubRunnerProvider.prototype.create = async function (...args) {
  try {
    return await create.apply(this, args);
  } catch (error) {
    mkdirSync(${JSON.stringify(other)}, { recursive: true });
    writeFileSync(join(${JSON.stringify(other)}, ".runner"), JSON.stringify({ agentId: 99, agentName: "runner-1" }));
    throw error;
  }
};
`,
      );

      const result = await runHydra(CREATE_ARGV, { bun: ["--preload", preload], cwd: f.root, env: createEnv(f) });

      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain("Resource not accessible by integration");
      expect(records(f)).toEqual([]);
      expect(existsSync(join(other, ".runner"))).toBe(true);
    },
    TEST_TIMEOUT_MS,
  );

  test(
    "registers one runner and records it when two invocations pick the same id",
    async () => {
      const f = fixture();
      const release = holdRegistration(f);
      const preload = writePreload(
        f,
        `import { readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const root = process.env.HYDRA_TEST_ROOT;
const marked = (prefix) => readdirSync(root).filter((name) => name.startsWith(prefix)).length;
const create = GitHubRunnerProvider.prototype.create;
const setupRunnerDir = GitHubRunnerProvider.prototype.setupRunnerDir;
GitHubRunnerProvider.prototype.create = async function (...args) {
  try {
    return await create.apply(this, args);
  } finally {
    writeFileSync(join(root, "finished-" + process.pid), "");
  }
};
GitHubRunnerProvider.prototype.setupRunnerDir = async function (...args) {
  writeFileSync(join(root, "arrived-" + process.pid), "");
  while (marked("arrived-") < 2 && marked("finished-") === 0) await Bun.sleep(10);
  return setupRunnerDir.apply(this, args);
};
`,
      );
      const invocations = [spawnCreate(f, preload), spawnCreate(f, preload)];
      const finished = invocations.map((invocation) => finish(invocation));

      try {
        const loser = await Promise.race(finished);
        expect(loser.exitCode).toBe(FAILURE);
        expect(loser.output).toContain("Runner directory already exists");
      } finally {
        writeFileSync(release, "");
      }

      const results = await Promise.all(finished);
      expect(results.map((result) => result.exitCode).sort()).toEqual([SUCCESS, FAILURE]);
      expect(registrations(f)).toHaveLength(1);
      expect(records(f)).toEqual([RUNNER_ID]);
      const directory = runnerDirectory(f);
      expect(existsSync(join(directory, ".runner"))).toBe(true);
      expect(existsSync(join(directory, "bin/Runner.Listener"))).toBe(true);
      expect(existsSync(join(directory, "externals"))).toBe(true);
    },
    TEST_TIMEOUT_MS,
  );
});
