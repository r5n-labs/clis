import { beforeEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { spawnAtlas, writeJson } from "../testing/helpers";

const USAGE_EXIT_CODE = 2;
const LIST_REMOVED = { hint: 'Run "atlas profiles" instead.', message: '"atlas profiles list" was removed' };
const SHOW_REMOVED = { hint: 'Run "atlas profiles <profile>" instead.', message: '"atlas profiles show" was removed' };

type CommandDescription = {
  name: string;
  tier: string;
  json: boolean;
  commands: unknown[];
  positionals: { name: string; required: boolean }[];
  options: { name: string; flag: string }[];
};

const tempRoot = tempDirectoryFactory("atlas-surface-");
let project: string;
let home: string;

beforeEach(() => {
  const root = tempRoot();
  project = join(root, "repo");
  home = join(root, "home");
  writeJson(join(project, ".atlas", "config.json"), { profiles: { app: { vars: { APP: "web" } } } });
});

function runAtlas(argv: readonly string[]) {
  return spawnAtlas(argv, { cwd: project, home });
}

describe("atlas self-description", () => {
  test("lists exactly the four primary commands without subcommands and the two retired paths", async () => {
    const result = await runAtlas(["--help", "--json"]);

    expect(result.exitCode).toBe(0);
    const description = JSON.parse(result.stdout) as { commands: CommandDescription[]; retired: unknown[] };
    expect(description.commands.map(({ name, tier, commands }) => ({ commands, name, tier }))).toEqual([
      { commands: [], name: "init", tier: "primary" },
      { commands: [], name: "profiles", tier: "primary" },
      { commands: [], name: "run", tier: "primary" },
      { commands: [], name: "export", tier: "primary" },
    ]);
    expect(description.retired).toEqual([
      { path: "atlas profiles list", replacement: "atlas profiles" },
      { path: "atlas profiles show", replacement: "atlas profiles <profile>" },
    ]);
  });

  test("describes profiles with an optional profile and --cwd, export without --stdout and init without --force", async () => {
    const result = await runAtlas(["--help", "--json"]);
    const commands = (JSON.parse(result.stdout) as { commands: CommandDescription[] }).commands;
    const byName = (name: string) => commands.find((command) => command.name === name);

    expect(byName("profiles")).toMatchObject({ json: true, positionals: [{ name: "profile", required: false }] });
    expect(byName("profiles")?.options.map((option) => option.flag)).toEqual(["--cwd"]);
    expect(byName("export")?.options.map((option) => option.flag)).toEqual(["--cwd", "--force", "--out", "--profile"]);
    expect(byName("init")?.options.map((option) => option.flag)).toEqual(["--global"]);
  });

  test("lists the commands under Commands: with no More commands: section", async () => {
    const result = await runAtlas(["--help"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Commands:");
    expect(result.stdout).not.toContain("More commands:");
  });
});

describe("retired profiles paths", () => {
  test.each([
    { argv: ["profiles", "list"], expected: LIST_REMOVED },
    { argv: ["profiles", "show", "app"], expected: SHOW_REMOVED },
    { argv: ["help", "profiles", "list"], expected: LIST_REMOVED },
    { argv: ["profiles", "show", "--help"], expected: SHOW_REMOVED },
  ])("$argv fails as a retired command in text mode", async ({ argv, expected }) => {
    const result = await runAtlas(argv);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stdout).toBe("");
    expect(result.stderr).toContain(expected.message);
    expect(result.stderr).toContain(expected.hint);
  });

  test.each([
    { argv: ["profiles", "list"], expected: LIST_REMOVED },
    { argv: ["profiles", "show", "app"], expected: SHOW_REMOVED },
    { argv: ["help", "profiles", "list"], expected: LIST_REMOVED },
    { argv: ["profiles", "show", "--help"], expected: SHOW_REMOVED },
  ])("$argv writes a RetiredCommand error document in JSON mode", async ({ argv, expected }) => {
    const result = await runAtlas([...argv, "--json"]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout)).toEqual({
      error: { _tag: "RetiredCommand", causes: [], exitCode: USAGE_EXIT_CODE, ...expected },
    });
  });

  test("leaves the child's arguments of atlas run alone", async () => {
    const result = await runAtlas(["run", "echo", "profiles", "list"]);

    expect(result).toEqual({ exitCode: 0, stderr: "", stdout: "profiles list\n" });
  });
});
