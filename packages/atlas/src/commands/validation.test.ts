import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnAtlas } from "../testing/helpers";

const COMMAND_NOT_FOUND_EXIT_CODE = 127;
const USAGE_EXIT_CODE = 2;
let fixtureRoot: string;
let project: string;

beforeEach(() => {
  fixtureRoot = realpathSync(mkdtempSync(join(tmpdir(), "atlas-validation-")));
  project = join(fixtureRoot, "project");
  mkdirSync(join(project, ".atlas"), { recursive: true });
  writeFileSync(
    join(project, ".atlas", "config.json"),
    JSON.stringify({
      defaults: { exportFile: ".env.generated", profiles: ["app"] },
      profiles: { app: { vars: { APP: "default" } } },
    }),
  );
});

afterEach(() => {
  rmSync(fixtureRoot, { force: true, recursive: true });
});

function runAtlas(argv: readonly string[]) {
  return spawnAtlas(argv, { cwd: project, home: join(fixtureRoot, "home") });
}

describe("Atlas option validation", () => {
  test.each(
    [
      ["export", "--profiles", "prod", "--force"],
      ["export", "--ouput", "other.env", "--force"],
      ["init", "--globla", "--force"],
      ["profiles", "list", "--jsno"],
      ["profiles", "show", "app", "--jsno"],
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
    { argv: ["profiles", "list", "--cwd", ""], message: "--cwd must not be empty" },
    { argv: ["profiles", "show", "app", "--cwd", ""], message: "--cwd must not be empty" },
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
  test.each([["list"], ["show", "app"]].map((argv) => ({ argv })))(
    "writes one error document to stdout for malformed config in %j",
    async ({ argv }) => {
      writeFileSync(join(project, ".atlas", "config.json"), "{invalid json");
      const result = await runAtlas(["profiles", ...argv, "--json"]);
      expect(result.exitCode).toBe(1);
      expect(JSON.parse(result.stdout).error.message).toContain("Invalid JSON in Atlas config");
      expect(result.stderr).toContain("Invalid JSON in Atlas config");
    },
  );

  test("reports unknown flags as a usage error document in JSON mode", async () => {
    const result = await runAtlas(["profiles", "list", "--json", "--bad"]);
    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "UsageError", exitCode: USAGE_EXIT_CODE });
  });
});

describe("Atlas initialisation", () => {
  test("preserves an existing config unless force is explicit", async () => {
    const path = join(project, ".atlas", "config.json");
    const before = readFileSync(path, "utf8");
    const refused = await runAtlas(["init"]);
    expect(refused.exitCode).toBe(1);
    expect(readFileSync(path, "utf8")).toBe(before);
    const forced = await runAtlas(["init", "--force", "--json"]);
    expect(forced.exitCode).toBe(0);
    expect(JSON.parse(forced.stdout)).toEqual({ path });
    expect(JSON.parse(readFileSync(path, "utf8")).profiles).toEqual({});
  });

  test("force replaces a config symlink without changing the linked config", async () => {
    const path = join(project, ".atlas", "config.json");
    const target = join(fixtureRoot, "shared-config.json");
    const before = readFileSync(path, "utf8");
    writeFileSync(target, before);
    rmSync(path);
    symlinkSync(target, path);
    const result = await runAtlas(["init", "--force"]);
    expect(result.exitCode).toBe(0);
    expect(lstatSync(path).isSymbolicLink()).toBe(false);
    expect(readFileSync(target, "utf8")).toBe(before);
  });
});
