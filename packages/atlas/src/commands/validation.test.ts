import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { spawnAtlas, writeJson } from "../testing/helpers";

type ErrorDocument = { _tag: string; message: string; hint?: string; exitCode: number; causes: string[] };

const COMMAND_NOT_FOUND_EXIT_CODE = 127;
const USAGE_EXIT_CODE = 2;
const tempRoot = tempDirectoryFactory("atlas-validation-");
let fixtureRoot: string;
let project: string;

beforeEach(() => {
  fixtureRoot = tempRoot();
  project = join(fixtureRoot, "project");
  writeJson(join(project, ".atlas", "config.json"), {
    defaults: { exportFile: ".env.generated", profiles: ["app"] },
    profiles: { app: { vars: { APP: "default" } } },
  });
});

function runAtlas(argv: readonly string[]) {
  return spawnAtlas(argv, { cwd: project, home: join(fixtureRoot, "home") });
}

describe("Atlas option validation", () => {
  test.each(
    [
      ["export", "--profiles", "prod", "--force"],
      ["export", "--ouput", "other.env", "--force"],
      ["init", "--globla"],
      ["profiles", "--jsno"],
      ["profiles", "app", "--jsno"],
    ].map((argv) => ({ argv })),
  )("rejects misspelled options in %j as usage errors", async ({ argv }) => {
    const before = readFileSync(join(project, ".atlas", "config.json"), "utf8");
    const result = await runAtlas(argv);
    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain("Unknown option");
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
    expect(readFileSync(join(project, ".atlas", "config.json"), "utf8")).toBe(before);
  });

  test.each([
    { argv: ["export", "--out", ""], message: "--out must not be empty" },
    { argv: ["export", "--cwd", "   "], message: "--cwd must not be empty" },
    { argv: ["profiles", "--cwd", ""], message: "--cwd must not be empty" },
    { argv: ["profiles", "app", "--cwd", ""], message: "--cwd must not be empty" },
    { argv: ["run", "--cwd=   ", "--", process.execPath, "-e", ""], message: "--cwd must not be empty" },
    {
      argv: ["run", "--profile= , , ", "--", process.execPath, "-e", ""],
      message: "--profile must include at least one profile",
    },
  ])("rejects blank option values in %j as usage errors", async ({ argv, message }) => {
    const result = await runAtlas(argv);
    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stderr).toContain(message);
    expect(existsSync(join(project, ".env.generated"))).toBe(false);
  });

  test.each([false, true])("rejects a directory output with a consistent error (force=%j)", async (force) => {
    const output = join(project, "output.env");
    mkdirSync(output);
    const result = await runAtlas(["export", "--out", output, ...(force ? ["--force"] : [])]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Output path is not a regular file:");
    expect(result.stderr).not.toContain("Use --force");
  });

  test("reports missing working directories before attempting the child command", async () => {
    const cwd = join(project, "missing");
    const result = await runAtlas(["run", "--cwd", cwd, "--", process.execPath, "-e", ""]);
    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stderr).toContain(`Working directory is not a directory: ${cwd}`);
  });

  test("expands ~ in run --cwd like the other path options", async () => {
    const home = join(fixtureRoot, "home");
    mkdirSync(join(home, "work"), { recursive: true });
    const result = await runAtlas([
      "run",
      "--cwd",
      "~/work",
      "--",
      process.execPath,
      "-e",
      "console.log(process.cwd())",
    ]);
    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).toEndWith(join("home", "work"));
  });

  test("reports a missing executable with the command-not-found exit code", async () => {
    const command = join(project, "missing-executable");
    const result = await runAtlas(["run", "--", command]);
    expect(result.exitCode).toBe(COMMAND_NOT_FOUND_EXIT_CODE);
    expect(result.stderr).toContain(`Command not found: ${command}`);
  });
});

describe("Atlas JSON errors", () => {
  async function errorDocument(argv: readonly string[]) {
    const result = await runAtlas([...argv, "--json"]);
    expect(result.exitCode).toBe(1);
    return JSON.parse(result.stdout).error as ErrorDocument;
  }

  test.each([[["profiles", "missing"]], [["export", "-p", "missing"]]])(
    "tags an unknown profile in %j as AtlasUnknownProfile",
    async (argv) => {
      expect(await errorDocument(argv)).toEqual({
        _tag: "AtlasUnknownProfile",
        causes: [],
        exitCode: 1,
        hint: "Run 'atlas profiles'",
        message: "Unknown Atlas profile: missing",
      });
    },
  );

  test("prints the same unknown-profile message and hint for atlas run", async () => {
    const result = await runAtlas(["run", "-p", "missing", "--", process.execPath, "-e", ""]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Unknown Atlas profile: missing");
    expect(result.stderr).toContain("Run 'atlas profiles'");
  });

  test("tags an inheritance cycle as AtlasProfileCycle with a hint", async () => {
    writeJson(join(project, ".atlas", "config.json"), { profiles: { a: { extends: ["b"] }, b: { extends: ["a"] } } });

    const error = await errorDocument(["export", "-p", "a"]);

    expect(error).toMatchObject({ _tag: "AtlasProfileCycle", message: "Profile inheritance cycle: a -> b -> a" });
    expect(error.hint).toBe("Remove a from the extends of b");
  });

  test.each([[["profiles"]], [["profiles", "app"]], [["export"]]])(
    "tags invalid JSON in %j as AtlasInvalidConfig and keeps the parser error",
    async (argv) => {
      const configPath = join(project, ".atlas", "config.json");
      writeFileSync(configPath, "{invalid json");

      const error = await errorDocument(argv);

      expect(error).toMatchObject({
        _tag: "AtlasInvalidConfig",
        hint: "Fix the JSON syntax in the config file",
        message: `Invalid JSON in Atlas config ${configPath}`,
      });
      expect(error.causes).toHaveLength(1);
      expect(error.causes[0]).toBeString();
    },
  );

  test("tags a config that fails validation as AtlasInvalidConfig with a hint", async () => {
    const configPath = join(project, ".atlas", "config.json");
    writeJson(configPath, { profiles: { app: { vars: "not an object" } } });

    const error = await errorDocument(["profiles"]);

    expect(error).toMatchObject({
      _tag: "AtlasInvalidConfig",
      hint: "Fix the reported field in the config file",
      message: `Invalid Atlas config at ${configPath}: profiles["app"].vars must be an object`,
    });
  });

  test.each([false, true])("tags a directory output as AtlasOutputNotFile (force=%j)", async (force) => {
    const output = join(project, "output.env");
    mkdirSync(output);

    const error = await errorDocument(["export", "--out", output, ...(force ? ["--force"] : [])]);

    expect(error).toMatchObject({
      _tag: "AtlasOutputNotFile",
      message: `Output path is not a regular file: ${output}`,
    });
    expect(error.hint).toBeString();
    expect(error.hint).not.toContain("--force");
  });

  test("tags an existing output as AtlasOutputExists and keeps the --force hint for export", async () => {
    const output = join(project, ".env.generated");
    writeFileSync(output, "EXISTING=1\n");

    const error = await errorDocument(["export"]);

    expect(error).toEqual({
      _tag: "AtlasOutputExists",
      causes: [],
      exitCode: 1,
      hint: "Use --force to overwrite it",
      message: `Output file already exists: ${output}`,
    });
    expect(readFileSync(output, "utf8")).toBe("EXISTING=1\n");
  });

  test.each([
    {
      name: "init with .atlas as a regular file",
      setup: () => {
        const directory = join(fixtureRoot, "blocked");
        mkdirSync(directory, { recursive: true });
        writeFileSync(join(directory, ".atlas"), "");
        return { argv: ["init"], cwd: directory, requested: join(directory, ".atlas", "config.json") };
      },
    },
    {
      name: "export --out under a regular file",
      setup: () => {
        writeFileSync(join(project, "blocker"), "");
        return {
          argv: ["export", "--out", "blocker/out.env"],
          cwd: project,
          requested: join(project, "blocker", "out.env"),
        };
      },
    },
  ])("tags a write failure of $name as AtlasWriteFailed naming the requested path", async ({ setup }) => {
    const { argv, cwd, requested } = setup();

    const result = await spawnAtlas([...argv, "--json"], { cwd, home: join(fixtureRoot, "home") });

    expect(result.exitCode).toBe(1);
    const { error } = JSON.parse(result.stdout);
    expect(error).toMatchObject({ _tag: "AtlasWriteFailed", message: `Failed to write ${requested}` });
    expect(error.message).not.toContain(".tmp");
    expect(error.hint).toBeString();
    expect(error.causes.length).toBeGreaterThan(0);
  });
});
