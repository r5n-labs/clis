import { describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { FAILURE, hydraEnv, runHydra, SUCCESS, USAGE } from "./helpers/cli";

const PACKAGE_ROOT = resolve(import.meta.dir, "..");
const URL = "https://github.com/acme/app";
const SUPPORTED = "Hydra supports only github on osx and linux";

type Json = Record<string, unknown>;

const tempRoot = tempDirectoryFactory("hydra-scope-cuts-");

function home(config: Json) {
  const root = tempRoot();
  const directory = join(root, "home");
  mkdirSync(directory, { recursive: true });
  const configPath = join(directory, "config.json");
  writeFileSync(configPath, JSON.stringify(config));
  const run = (argv: readonly string[]) => runHydra(argv, { cwd: root, env: hydraEnv(root) });
  return { configPath, root, run };
}

function profile(overrides: Json = {}): Json {
  return {
    directory: "/srv/runners",
    name: "runner",
    numberOfMachines: 1,
    os: "osx",
    provider: "github",
    url: URL,
    ...overrides,
  };
}

function runner(overrides: Json = {}): Json {
  return { directory: "/srv/runners/runner-1", id: "runner-1", profile: "main", provider: "github", ...overrides };
}

describe("unsupported providers and systems", () => {
  test.each([
    { config: { profiles: { main: profile({ provider: "gitlab" }) } }, key: "profiles.main.provider" },
    {
      config: { profiles: { main: profile() }, runners: [runner({ provider: "gitlab" })] },
      key: "runners[0].provider",
    },
    { config: { profiles: { main: profile({ os: "windows" }) } }, key: "profiles.main.os" },
  ])("$key fails at config load for every command but help, and doctor reports it", async ({ config, key }) => {
    const f = home(config);

    const results = await Promise.all(
      [["status"], ["start"], ["profile"], ["service"], ["alerts"], ["cleanup", "--dry-run"]].map((argv) =>
        f.run(argv),
      ),
    );
    const doctor = await f.run(["doctor"]);
    const help = await f.run(["--help"]);

    for (const result of [...results, doctor]) {
      expect(result.exitCode).toBe(FAILURE);
      expect(result.output).toContain(key);
      expect(result.output).toContain(SUPPORTED);
    }
    expect(doctor.output).toContain("Home ");
    expect(help.exitCode).toBe(SUCCESS);
  });
});

describe("dead profile fields", () => {
  test("init no longer writes overwrite or run", async () => {
    const root = tempRoot();

    const result = await runHydra(["init", URL], { cwd: root, env: hydraEnv(root) });

    expect(result.exitCode).toBe(SUCCESS);
    const saved = JSON.parse(readFileSync(join(root, "home/config.json"), "utf8"));
    expect(Object.keys(saved.profiles.main)).not.toContain("overwrite");
    expect(Object.keys(saved.profiles.main)).not.toContain("run");
  });

  test("a config.json that still holds them loads", async () => {
    const f = home({ defaultProfile: "main", profiles: { main: profile({ overwrite: true, run: false }) } });

    const result = await f.run(["profile", "--json"]);

    expect(result.exitCode).toBe(SUCCESS);
    expect(JSON.parse(result.stdout).profiles[0].name).toBe("main");
  });
});

describe("removed options and assets", () => {
  test.each([
    { argv: ["logs", "--open"], message: "Unknown option: --open" },
    { argv: ["logs", "runner-1", "-o"], message: "Unknown option: -o" },
    { argv: ["logs", "--lines", "0"], message: "--lines must be a positive whole number" },
    { argv: ["logs", "--lines", "2.5"], message: "--lines must be a positive whole number" },
  ])("$argv is a usage error", async ({ argv, message }) => {
    const f = home({ profiles: { main: profile() }, runners: [runner()] });

    const result = await f.run(argv);

    expect(result.exitCode).toBe(USAGE);
    expect(result.output).toContain(message);
  });

  test("the tart and guest scripts are gone", () => {
    expect(readdirSync(join(PACKAGE_ROOT, "assets"))).toEqual(["logo.svg"]);
  });
});
