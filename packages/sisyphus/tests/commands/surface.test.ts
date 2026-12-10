import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { readdirSync, rmSync } from "node:fs";
import { initRepository, isolatedGitEnv } from "@r5n/cli-core/testing";
import { runSis } from "../helpers/cli";
import { createWorkspaceFixture } from "../helpers/workspace";

const USAGE_EXIT_CODE = 2;
const MIGRATE_HINT =
  "Install @r5n/sisyphus@0.15 once to import changesets: bun add --global @r5n/sisyphus@0.15 && sis migrate";

const RETIRED: readonly [string, string][] = [
  ["stone list", 'Run "sis stone" instead.'],
  ["stone show", 'Run "sis stone <id>" instead.'],
  ["stone delete", 'Run "sis stone <id> --delete" instead.'],
  ["stone edit", 'Run "sis stone <id> --message <text>" instead.'],
  ["stone merge", 'Run "sis stone <id> <id> --merge --message <text>" instead.'],
  ["pr", 'Run "sis version --from-pr --url <url>" instead.'],
  ["actions", 'Run "sis init --ci all" instead.'],
  ["actions init", 'Run "sis init --ci all" instead.'],
  ["actions release-pr", 'Run "sis roll --pr" instead.'],
  ["migrate", MIGRATE_HINT],
];

type HelpDocument = {
  commands: { name: string; tier: string; commands: unknown[] }[];
  retired: { path: string; replacement: string; hint?: string }[];
};

let root: string;

beforeEach(() => {
  root = createWorkspaceFixture([{ name: "@fixture/foo" }], "sisyphus-surface-");
  initRepository(root, { commit: "chore: initial" });
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

function sis(args: string[]) {
  return runSis(args, { cwd: root, env: isolatedGitEnv() });
}

function lines(text: string, heading: string): string[] {
  const start = text.indexOf(`${heading}\n`);
  if (start === -1) return [];
  const block = text.slice(start + heading.length + 1).split("\n\n")[0] ?? "";
  return block
    .split("\n")
    .map((line) => line.trim().split(/\s+/)[0] ?? "")
    .filter(Boolean);
}

describe("command surface", () => {
  test("help JSON lists five top-level commands with tiers and no subcommands", async () => {
    const result = await sis(["--help", "--json"]);

    expect(result.exitCode).toBe(0);
    const document = JSON.parse(result.stdout) as HelpDocument;
    expect(document.commands.map(({ name, tier }) => ({ name, tier }))).toEqual([
      { name: "check", tier: "primary" },
      { name: "init", tier: "advanced" },
      { name: "roll", tier: "primary" },
      { name: "stone", tier: "primary" },
      { name: "version", tier: "primary" },
    ]);
    expect(document.commands.every((command) => command.commands.length === 0)).toBe(true);
    expect(document.retired.map((entry) => entry.path).sort()).toEqual(RETIRED.map(([path]) => `sis ${path}`).sort());
  });

  test("text help prints the primary commands under Commands and init under More commands", async () => {
    const result = await sis(["--help"]);

    expect(result.exitCode).toBe(0);
    expect(lines(result.stdout, "Commands:")).toEqual(["check", "roll", "stone", "version"]);
    expect(lines(result.stdout, "More commands:")).toEqual(["init"]);
  });
});

describe("retired commands", () => {
  test.each(RETIRED)("sis %s exits 2 with RetiredCommand and names its replacement", async (path, hint) => {
    const forms = [path.split(" "), ["help", ...path.split(" ")], [...path.split(" "), "--help"]];

    for (const args of forms) {
      const result = await sis([...args, "--json"]);

      expect(result.exitCode).toBe(USAGE_EXIT_CODE);
      expect(JSON.parse(result.stdout).error).toMatchObject({
        _tag: "RetiredCommand",
        hint,
        message: `"sis ${path}" was removed`,
      });
    }
  });

  test("the longest retired path wins over its group", async () => {
    const releasePr = await sis(["actions", "release-pr", "--dry-run", "--json"]);
    const init = await sis(["actions", "init", "--all", "--json"]);

    expect(releasePr.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(releasePr.stdout).error).toMatchObject({ hint: 'Run "sis roll --pr" instead.' });
    expect(init.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(init.stdout).error).toMatchObject({ message: '"sis actions init" was removed' });
  });

  test("a retired command changes nothing in the repository", async () => {
    const before = readdirSync(root).sort();

    await sis(["migrate", "--yes"]);
    await sis(["actions", "init", "--all", "--yes"]);

    expect(readdirSync(root).sort()).toEqual(before);
  });
});

describe("removed options", () => {
  test.each([
    [["roll", "--preview"], "--preview"],
    [["roll", "--keep"], "--keep"],
    [["roll", "--no-commit"], "--no-commit"],
    [["check", "--config"], "--config"],
    [["check", "-c"], "-c"],
    [["stone", "-v"], "-v"],
  ])("%j exits 2 as an unknown option", async (args, option) => {
    const result = await sis([...args, "--json"]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "UsageError", message: `Unknown option: ${option}` });
  });
});
