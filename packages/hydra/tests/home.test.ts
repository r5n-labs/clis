import { afterEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { API_URL_ENV } from "../src/github";
import { type HomeSource, resolveHome, resolveStatePath } from "../src/home";
import type { HydraConfig } from "../src/types";
import { type FakeGitHub, fakeGitHub, UNREACHABLE_API_URL } from "./helpers/fake-github";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const SUCCESS = 0;
const FAILURE = 1;
const USAGE = 2;
const MODE_MASK = 0o777;
const EXECUTABLE_MODE = 0o755;
const SLEEP_SECONDS = "60";
const PRIVATE_DIRECTORY_MODE = 0o700;
const URL = "https://github.com/acme/app";
const GH_TOKEN = "gh-login-token";
const REMOVAL_TOKEN = "removal-secret";
const roots: string[] = [];
const sleepers: Bun.Subprocess[] = [];
const fakes: FakeGitHub[] = [];

const { HYDRA_HOME: _inheritedHome, ...baseEnv } = process.env;

afterEach(async () => {
  for (const sleeper of sleepers.splice(0)) sleeper.kill();
  await Promise.all(fakes.splice(0).map((fake) => fake.stop()));
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function fixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "hydra-home-")));
  roots.push(root);
  const user = join(root, "user");
  mkdirSync(user);
  return { root, user };
}

function directory(...parts: string[]): string {
  const path = join(...parts);
  mkdirSync(path, { recursive: true });
  return path;
}

async function run(argv: readonly string[], cwd: string, env: Record<string, string>) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd,
    env: { ...baseEnv, [API_URL_ENV]: UNREACHABLE_API_URL, ...env },
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: stdout + stderr };
}

function legacyHome(parent: string): { config: string; home: string } {
  const home = directory(parent, ".hydra");
  const runner = directory(home, "runners", "runner-1");
  writeFileSync(join(runner, ".runner"), JSON.stringify({ agentName: "runner-1" }));
  const config = {
    defaultProfile: "default",
    profiles: {
      default: {
        directory: ".hydra/runners",
        name: "runner",
        numberOfMachines: 1,
        os: "osx",
        overwrite: false,
        provider: "github",
        run: false,
        url: URL,
      },
    },
    runners: [
      {
        createdAt: "2026-01-01T00:00:00.000Z",
        directory: ".hydra/runners/runner-1",
        id: "runner-1",
        name: "runner-1",
        profile: "default",
        provider: "github",
        url: URL,
      },
    ],
  };
  writeFileSync(join(home, "config.json"), JSON.stringify(config));
  return { config: join(home, "config.json"), home };
}

function script(path: string, source: string) {
  writeFileSync(path, source, { mode: EXECUTABLE_MODE });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function userHomeWithRunningRunner(user: string) {
  const home = directory(user, ".hydra");
  const runner = directory(home, "runners", "build-1");
  const sleeper = Bun.spawn(["sleep", SLEEP_SECONDS], { stderr: "ignore", stdout: "ignore" });
  sleepers.push(sleeper);
  writeFileSync(join(runner, ".runner"), JSON.stringify({ agentName: "build-1", gitHubUrl: URL }));
  writeFileSync(join(runner, ".pid"), String(sleeper.pid));
  const config: HydraConfig = {
    defaultProfile: "default",
    profiles: {
      default: {
        directory: join(home, "runners"),
        name: "build",
        numberOfMachines: 1,
        os: "osx",
        overwrite: false,
        provider: "github",
        run: false,
        url: URL,
      },
    },
    runners: [
      {
        createdAt: "2026-01-01T00:00:00.000Z",
        directory: runner,
        id: "build-1",
        name: "build-1",
        profile: "default",
        provider: "github",
        url: URL,
      },
    ],
  };
  writeFileSync(join(home, "config.json"), JSON.stringify(config));
  return { config: join(home, "config.json"), home, pid: sleeper.pid, runner };
}

describe("resolveStatePath", () => {
  test.each([
    { home: "/srv/fleet/.hydra", path: ".hydra/runners", resolved: "/srv/fleet/.hydra/runners" },
    { home: "/srv/hydra", path: "runners", resolved: "/srv/hydra/runners" },
    { home: "/srv/hydra", path: "/data/runners", resolved: "/data/runners" },
  ])("resolves $path in $home to $resolved", ({ home, path, resolved }) => {
    expect(resolveStatePath(home, path)).toBe(resolved);
  });
});

describe("resolveHome", () => {
  test.each([
    {
      argv: ["status", "--home", "/srv/a"],
      env: { HOME: "/u", HYDRA_HOME: "/srv/b" },
      home: "/srv/a",
      rest: ["status"],
      source: "flag",
    },
    {
      argv: ["--home=/srv/a/", "status"],
      env: { HYDRA_HOME: "/srv/b" },
      home: "/srv/a",
      rest: ["status"],
      source: "flag",
    },
    {
      argv: ["status"],
      env: { HOME: "/u", HYDRA_HOME: "/srv/b" },
      home: "/srv/b",
      rest: ["status"],
      source: "environment",
    },
    { argv: ["status"], env: { HOME: "/u", HYDRA_HOME: "" }, home: "/u/.hydra", rest: ["status"], source: "default" },
    {
      argv: ["status", "--", "--home", "/srv/a"],
      env: { HOME: "/u" },
      home: "/u/.hydra",
      rest: ["status", "--", "--home", "/srv/a"],
      source: "default",
    },
  ])("picks $home from $source for $argv", ({ argv, env, home, rest, source }) => {
    expect(resolveHome(argv, env)).toEqual({ argv: [...rest], home, source: source as HomeSource });
  });

  test.each([
    { argv: ["status", "--home", "fleet"], env: {}, message: "--home must be an absolute path: fleet" },
    { argv: ["status"], env: { HYDRA_HOME: "fleet/.hydra" }, message: "HYDRA_HOME must be an absolute path" },
    { argv: ["status", "--home"], env: {}, message: "--home needs a directory" },
    { argv: ["--home", "--interactive"], env: {}, message: "--home needs a directory" },
    { argv: ["--home=", "status"], env: {}, message: "--home needs a directory" },
    { argv: ["--home=/srv/a", "status", "--home", "/srv/b"], env: {}, message: "--home can only be provided once" },
  ])("refuses $argv with $env", ({ argv, env, message }) => {
    expect(() => resolveHome(argv, env)).toThrow(message);
  });
});

describe("Hydra home", () => {
  test("one home in the user's home directory serves every working directory", async () => {
    const { root, user } = fixture();
    const first = directory(root, "first");
    const second = directory(root, "second");
    const home = join(user, ".hydra");

    expect((await run(["legacy", "init", URL], first, { HOME: user })).exitCode).toBe(SUCCESS);
    const listed = await run(["legacy", "profile", "list"], second, { HOME: user });

    expect(listed.exitCode).toBe(SUCCESS);
    expect(listed.output).toContain(URL);
    const config = JSON.parse(readFileSync(join(home, "config.json"), "utf8")) as HydraConfig;
    expect(config.profiles.default?.directory).toBe(join(home, "runners"));
    expect(statSync(home).mode & MODE_MASK).toBe(PRIVATE_DIRECTORY_MODE);
    expect(existsSync(join(home, "shared"))).toBe(true);
    expect(existsSync(join(first, ".hydra"))).toBe(false);
    expect(existsSync(join(second, ".hydra"))).toBe(false);
  });

  test("a 0.x home keeps its relative runner directories from any working directory", async () => {
    const { root, user } = fixture();
    const legacy = legacyHome(directory(root, "fleet"));
    const original = readFileSync(legacy.config, "utf8");

    const status = await run(["legacy", "status"], directory(root, "elsewhere"), {
      HOME: user,
      HYDRA_HOME: legacy.home,
    });

    expect(status.exitCode).toBe(SUCCESS);
    expect(status.output).toMatch(/runner-1\s+registered/);
    expect(readFileSync(legacy.config, "utf8")).toBe(original);
  });

  test("a home in the working directory is reported and left alone", async () => {
    const { root, user } = fixture();
    const fleet = directory(root, "fleet");
    const legacy = legacyHome(fleet);
    const original = readFileSync(legacy.config, "utf8");

    const status = await run(["legacy", "status"], fleet, { HOME: user });

    expect(status.exitCode).toBe(FAILURE);
    expect(status.output).toContain(`Ignoring ${legacy.home}: Hydra keeps its state in ${join(user, ".hydra")}`);
    expect(status.output).toContain(`pass --home ${legacy.home} or set HYDRA_HOME=${legacy.home}`);
    expect(status.output).toContain("No profiles configured");
    expect(readFileSync(legacy.config, "utf8")).toBe(original);
  });

  test.each([
    { argv: ["legacy", "halt", "default", "build-1"] },
    { argv: ["legacy", "remove", "default", "build-1"] },
    { argv: ["legacy", "profile", "remove", "default"] },
    { argv: ["legacy", "init", URL, "--force"] },
    { argv: ["--interactive"] },
    { argv: ["legacy", "halt", "default", "--", "--help"] },
    { argv: ["--", "legacy", "halt", "default", "build-1"] },
  ])("refuses $argv in a directory with its own home when no home is selected", async ({ argv }) => {
    const { root, user } = fixture();
    const fleet = directory(root, "old-fleet");
    const legacy = legacyHome(fleet);
    const current = userHomeWithRunningRunner(user);
    const legacyContent = readFileSync(legacy.config, "utf8");
    const currentContent = readFileSync(current.config, "utf8");

    const refused = await run(argv, fleet, { HOME: user });

    expect(refused.exitCode).toBe(FAILURE);
    expect(refused.output).toContain(
      `This directory holds the Hydra home ${legacy.home}, but no home was selected, so this command would act on ${current.home}`,
    );
    expect(refused.output).toContain(
      `Pass --home <path> or set HYDRA_HOME to choose ${legacy.home} or ${current.home}`,
    );
    expect(isAlive(current.pid)).toBe(true);
    expect(existsSync(current.runner)).toBe(true);
    expect(readFileSync(current.config, "utf8")).toBe(currentContent);
    expect(readFileSync(legacy.config, "utf8")).toBe(legacyContent);
  });

  test.each([
    { argv: ["--help", "legacy", "remove", "default"], command: "legacy remove" },
    { argv: ["-h", "legacy", "halt", "default", "build-1"], command: "legacy halt" },
  ])("prints help for $argv in a directory with its own home when no home is selected", async ({ argv, command }) => {
    const { root, user } = fixture();
    const fleet = directory(root, "old-fleet");
    legacyHome(fleet);
    const current = userHomeWithRunningRunner(user);
    const currentContent = readFileSync(current.config, "utf8");

    const help = await run(argv, fleet, { HOME: user });

    expect(help.exitCode).toBe(SUCCESS);
    expect(help.output).toContain(`  hydra ${command} [profile] [ids...] [options]`);
    expect(help.output).not.toContain("but no home was selected");
    expect(isAlive(current.pid)).toBe(true);
    expect(readFileSync(current.config, "utf8")).toBe(currentContent);
  });

  test("an explicit home lets a command run from a directory with another home", async () => {
    const { root, user } = fixture();
    const fleet = directory(root, "old-fleet");
    const legacy = legacyHome(fleet);
    const current = userHomeWithRunningRunner(user);

    const stopped = await run(["legacy", "halt", "default", "build-1", "--home", current.home], fleet, { HOME: user });

    expect(stopped.exitCode).toBe(SUCCESS);
    expect(stopped.output).toContain(`Ignoring ${legacy.home}: Hydra keeps its state in ${current.home}`);
    expect(stopped.output).toContain("Stopped 1 runner(s).");
    expect(isAlive(current.pid)).toBe(false);
  });

  test("a mutating command on a 0.x home acts on its own runners and leaves the profiles it does not change", async () => {
    const { root, user } = fixture();
    const fleet = directory(root, "fleet");
    const legacy = legacyHome(fleet);
    const elsewhere = directory(root, "elsewhere");
    const decoy = directory(elsewhere, ".hydra", "runners", "runner-1");
    const bin = directory(root, "bin");
    const calls = join(root, "config-calls");
    script(
      join(bin, "gh"),
      `#!/bin/sh\nif [ "$*" = "auth token --hostname github.com" ]; then echo ${GH_TOKEN}; else exit 1; fi\n`,
    );
    const api = fakeGitHub((request, url) =>
      request.method === "POST" &&
      url.pathname === "/repos/acme/app/actions/runners/remove-token" &&
      request.headers.get("authorization") === `Bearer ${GH_TOKEN}`
        ? Response.json({ token: REMOVAL_TOKEN }, { status: 201 })
        : undefined,
    );
    fakes.push(api);
    const runner = join(legacy.home, "runners", "runner-1");
    writeFileSync(join(runner, ".runner"), JSON.stringify({ agentName: "runner-1", gitHubUrl: URL }));
    script(
      join(runner, "config.sh"),
      `#!/bin/sh\necho "$PWD $1 $ACTIONS_RUNNER_INPUT_TOKEN" >> ${JSON.stringify(calls)}\n`,
    );

    const removed = await run(["legacy", "remove", "default", "runner-1", "--home", legacy.home], elsewhere, {
      [API_URL_ENV]: api.url,
      HOME: user,
      PATH: `${bin}:${baseEnv.PATH}`,
    });

    expect(removed.exitCode).toBe(SUCCESS);
    expect(readFileSync(calls, "utf8")).toBe(`${runner} remove ${REMOVAL_TOKEN}\n`);
    expect(api.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
      "POST /repos/acme/app/actions/runners/remove-token",
    ]);
    expect(existsSync(runner)).toBe(false);
    expect(existsSync(decoy)).toBe(true);
    const saved = JSON.parse(readFileSync(legacy.config, "utf8")) as HydraConfig;
    expect(saved.profiles.default?.directory).toBe(".hydra/runners");
    expect(saved.runners).toEqual([]);
  });

  test.each([
    { argv: ["--version"], exitCode: SUCCESS, expected: ["HYDRA"] },
    { argv: ["--help"], exitCode: SUCCESS, expected: ["doctor"] },
    { argv: ["legacy", "status", "--help"], exitCode: SUCCESS, expected: ["status"] },
    { argv: ["--help", "legacy", "halt"], exitCode: SUCCESS, expected: ["hydra legacy halt [profile] [ids...]"] },
    {
      argv: ["-h", "legacy", "remove", "default", "build-1"],
      exitCode: SUCCESS,
      expected: ["hydra legacy remove [profile] [ids...]"],
    },
    {
      argv: ["legacy", "status"],
      exitCode: FAILURE,
      expected: ["Cannot read config at", "or select another home with --home; hydra doctor lists the homes it finds"],
    },
    { argv: ["doctor"], exitCode: FAILURE, expected: ["Home ", "Cannot read config at", "hydra doctor lists"] },
  ])("$argv handles an unreadable config", async ({ argv, exitCode, expected }) => {
    const { root, user } = fixture();
    const home = directory(root, "state");
    writeFileSync(join(home, "config.json"), "{broken");

    const result = await run(argv, root, { HOME: user, HYDRA_HOME: home });

    expect(result.exitCode).toBe(exitCode);
    for (const text of expected) expect(result.output).toContain(text);
    expect(readFileSync(join(home, "config.json"), "utf8")).toBe("{broken");
  });

  test.each([
    { content: "{broken", message: "Cannot read config at" },
    {
      content: JSON.stringify({ profiles: { default: { name: "runner", os: "osx", provider: "github", url: URL } } }),
      message: "profiles.default.directory is missing",
    },
    { content: JSON.stringify({ profiles: {}, runners: {} }), message: "runners must be a list" },
    {
      content: JSON.stringify({ profiles: {}, runners: [{ id: "runner-1", profile: "default" }] }),
      message: "runners[0].directory is missing",
    },
    {
      content: JSON.stringify({ credentials: { appId: 1, mode: "app", privateKeyPath: "/srv/app.pem" }, profiles: {} }),
      message: "credentials.installationId is missing",
    },
    {
      content: JSON.stringify({
        credentials: { appId: 1, installationId: 2, mode: "app", privateKeyPath: "keys/app.pem" },
        profiles: {},
      }),
      message: "credentials.privateKeyPath must be an absolute path",
    },
    {
      content: JSON.stringify({ credentials: { mode: "gh", privateKeyPath: "/srv/app.pem" }, profiles: {} }),
      message: "credentials.privateKeyPath is not a setting of the gh mode",
    },
  ])("refuses to start on an unusable config: $message", async ({ content, message }) => {
    const { root, user } = fixture();
    const home = directory(root, "state");
    writeFileSync(join(home, "config.json"), content);

    const result = await run(["legacy", "init", URL, "--force"], root, { HOME: user, HYDRA_HOME: home });

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain(message);
    expect(readFileSync(join(home, "config.json"), "utf8")).toBe(content);
    expect(existsSync(join(home, "runners"))).toBe(false);
    expect(existsSync(join(home, "shared"))).toBe(false);
  });

  test("a relative HYDRA_HOME stops the CLI before it reads any state", async () => {
    const { root, user } = fixture();

    const result = await run(["legacy", "status"], root, { HOME: user, HYDRA_HOME: "state" });

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain("HYDRA_HOME must be an absolute path: state");
    expect(existsSync(join(root, "state"))).toBe(false);
  });

  test("doctor lists other homes around the working directory before any pool or profile exists", async () => {
    const { root, user } = fixture();
    const workspace = directory(root, "workspace");
    const project = directory(workspace, "project");
    legacyHome(workspace);
    writeFileSync(join(directory(project, ".hydra"), "config.json"), "{broken");

    const result = await run(["doctor"], project, { HOME: user });

    expect(result.exitCode).toBe(FAILURE);
    expect(result.output).toContain(`Home ${join(user, ".hydra")}\n`);
    expect(result.output).toContain(`${join(project, ".hydra")}  unreadable config\n`);
    expect(result.output).toContain(`${join(workspace, ".hydra")}  1 profile, 1 runner\n`);
    expect(result.output).toContain("Run hydra pool add, or pass --home with one of the homes above");
  });
});
