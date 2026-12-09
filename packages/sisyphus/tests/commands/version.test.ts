import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ConfigManager } from "@r5n/cli-core";
import { git, initRepository, runProcess } from "@r5n/cli-core/testing";
import { version } from "../../src/commands/version";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import type { StoneJson } from "../../src/domain/Stone";
import type { SisyphusConfig } from "../../src/types";
import { runSis } from "../helpers/cli";
import { runCommand } from "../helpers/context";
import { createWorkspaceFixture } from "../helpers/workspace";

type VersionContext = Parameters<NonNullable<typeof version.run>>[0];
type CtxArgs = Partial<VersionContext["args"]>;
type CtxPositionals = Partial<VersionContext["positionals"]>;
type AskedPrompts = { confirm: string[]; multiselect: string[][]; text: string[] };

const PACKAGE_ROOT = join(import.meta.dir, "../..");
const VERSION_PATH = join(PACKAGE_ROOT, "src/commands/version.ts");
const CONFIG_HELPER_PATH = join(import.meta.dir, "../helpers/release-orchestrator.ts");
const CONTEXT_HELPER_PATH = join(import.meta.dir, "../helpers/context.ts");
const PROMPTS_PATH = Bun.resolveSync("@clack/prompts", PACKAGE_ROOT);
const PROMPTS_MARKER = "PROMPTS:";
const MESSAGE_PROMPT = "Stone message (used as commit message)";
const DESCRIPTION_PROMPT = "Description (optional, press enter to skip)";
const CONFIRM_PROMPT = "Create this stone?";
const UNCONFIRMED_SELECTIONS = [
  {
    args: { bump: "patch", message: "release: x" },
    error: "--bump selects every (filtered) package",
    label: "--bump without --all or --yes",
  },
  { args: { all: true }, error: "--all requires a valid --bump", label: "--all without --bump or a message" },
].flatMap((selection) => [false, true].map((interactive) => ({ ...selection, interactive })));

function makeCtx(
  config: ConfigManager<SisyphusConfig>,
  args: CtxArgs,
  options: { interactive?: boolean; positionals?: CtxPositionals } = {},
) {
  return {
    args: { all: false, dryRun: false, fromCommits: false, fromPr: false, yes: false, ...args },
    config,
    interactive: options.interactive ?? false,
    positionals: { description: undefined, message: undefined, ...options.positionals },
  };
}

async function executeInTty(root: string, args: CtxArgs, textAnswers: Record<string, string> = {}) {
  const source = `
    import { mock } from "bun:test";
    const original = { ...await import(${JSON.stringify(PROMPTS_PATH)}) };
    const textAnswers = ${JSON.stringify(textAnswers)};
    const asked = { confirm: [], multiselect: [], text: [] };
    mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({
      ...original,
      confirm: async ({ message }) => {
        asked.confirm.push(message);
        return true;
      },
      multiselect: async ({ message, options }) => {
        const offered = options.map((option) => option.value);
        asked.multiselect.push(offered);
        return message.includes("patch") ? offered : [];
      },
      text: async ({ message }) => {
        asked.text.push(message);
        return textAnswers[message] ?? "";
      },
    }));
    Object.defineProperty(process.stdin, "isTTY", { value: true });
    Object.defineProperty(process.stdout, "isTTY", { value: true });
    const { version } = await import(${JSON.stringify(VERSION_PATH)});
    const { runCommand } = await import(${JSON.stringify(CONTEXT_HELPER_PATH)});
    const { makeConfig } = await import(${JSON.stringify(CONFIG_HELPER_PATH)});
    await runCommand(version, {
      args: ${JSON.stringify({ all: false, dryRun: false, fromCommits: false, yes: false, ...args })},
      config: makeConfig(process.cwd()), interactive: true, positionals: {},
    });
    process.stdout.write(${JSON.stringify(PROMPTS_MARKER)} + JSON.stringify(asked) + "\\n");
  `;
  const { exitCode, stderr, stdout } = await runProcess([process.execPath, "--eval", source], { cwd: root });
  const asked = stdout.split("\n").find((line) => line.startsWith(PROMPTS_MARKER));

  if (exitCode !== 0 || !asked) throw new Error(`version in a TTY failed (${exitCode}): ${stderr.trim()}`);
  return JSON.parse(asked.slice(PROMPTS_MARKER.length)) as AskedPrompts;
}

describe("VersionCommand non-interactive flags", () => {
  let root: string;
  let config: ConfigManager<SisyphusConfig>;

  beforeEach(() => {
    root = createWorkspaceFixture([
      { name: "@fixture/foo", private: true },
      { name: "@fixture/bar", private: true },
    ]);
    process.chdir(root);
    config = new ConfigManager<SisyphusConfig>(join(root, ".sisyphus/config.json"), SISYPHUS_DEFAULT_CONFIG);
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  function readStones(): StoneJson[] {
    const dir = join(root, ".sisyphus/stones");
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((file) => file.endsWith(".json"))
      .map((file) => JSON.parse(readFileSync(join(dir, file), "utf-8")));
  }

  test("--bump patch --yes --message creates a stone for every package without prompting", async () => {
    const ctx = makeCtx(config, { bump: "patch", message: "release: everything", yes: true });

    await runCommand(version, ctx);

    const [stone] = readStones();
    expect(stone?.message).toBe("release: everything");
    expect([...(stone?.patch ?? [])].sort()).toEqual(["@fixture/bar", "@fixture/foo"]);
  });

  test("--bump minor --all --filter selects only matching packages", async () => {
    const ctx = makeCtx(config, { all: true, bump: "minor", filter: "foo", message: "feat: foo", yes: true });

    await runCommand(version, ctx);

    const [stone] = readStones();
    expect(stone?.minor).toEqual(["@fixture/foo"]);
    expect(stone?.patch).toBeUndefined();
  });

  test("per-bump package lists with --message route past the interactive prompts", async () => {
    const ctx = makeCtx(config, { message: "fix: foo", patch: "@fixture/foo", yes: true });

    await runCommand(version, ctx);

    const [stone] = readStones();
    expect(stone?.message).toBe("fix: foo");
    expect(stone?.patch).toEqual(["@fixture/foo"]);
  });

  test("--dryRun writes no stone", async () => {
    const ctx = makeCtx(config, { bump: "patch", dryRun: true, message: "release: dry", yes: true });

    await runCommand(version, ctx);

    expect(readStones()).toEqual([]);
  });

  test("trims --tag for persisted stones and dry-run previews", async () => {
    const persistedCtx = makeCtx(config, {
      message: "release: persisted tag",
      patch: "@fixture/foo",
      tag: " beta ",
      yes: true,
    });

    await runCommand(version, persistedCtx);

    const [stone] = readStones();
    expect(stone?.tag).toBe("beta");

    const { exitCode, stderr, stdout } = await runSis(
      [
        "version",
        "--patch",
        "@fixture/bar",
        "--message",
        "release: dry-run tag",
        "--yes",
        "--dry-run",
        "--tag",
        " rc1 ",
      ],
      { cwd: root },
    );

    expect(exitCode).toBe(0);
    expect(`${stdout}\n${stderr}`).toContain("1.0.1-rc1.0");
    expect(readStones()).toHaveLength(1);
  });

  test("dry-run preview shows graduation-aware versions for prerelease dependents", async () => {
    const prereleaseRoot = createWorkspaceFixture([
      { name: "@fx/core", private: true, version: "1.0.0-beta.0" },
      { dependencies: { "@fx/core": "workspace:^" }, name: "@fx/cli", private: true, version: "1.0.0-beta.0" },
    ]);

    try {
      const { exitCode, stderr, stdout } = await runSis(
        ["version", "--patch", "@fx/core", "--message", "fix: graduate", "--yes", "--dry-run"],
        { cwd: prereleaseRoot },
      );

      const output = `${stdout}\n${stderr}`;
      expect(exitCode).toBe(0);
      expect(output).toContain("@fx/core@1.0.0-beta.0 => 1.0.0");
      expect(output).toContain("@fx/cli@1.0.0-beta.0 => 1.0.0");
      expect(output).not.toContain("1.0.0-beta.1");
    } finally {
      rmSync(prereleaseRoot, { force: true, recursive: true });
    }
  });

  test("rejects invalid explicit tags before persisted and dry-run execution", async () => {
    const cases: Array<[string, string]> = [
      ["", "--tag cannot be empty"],
      ["   ", "--tag cannot be empty"],
      ["beta rc", "--tag must be a supported prerelease identifier"],
      ["beta.rc", "--tag must be a supported prerelease identifier"],
      ["beta_rc", "--tag must be a supported prerelease identifier"],
      ["beta-foo", "--tag must be a supported prerelease identifier"],
      ["01", "--tag must be a supported prerelease identifier"],
    ];

    for (const dryRun of [false, true]) {
      for (const [tag, message] of cases) {
        const ctx = makeCtx(config, { dryRun, message: "release: invalid tag", patch: "@fixture/foo", tag, yes: true });

        await expect(runCommand(version, ctx)).rejects.toThrow(message);
      }
    }

    expect(readStones()).toEqual([]);
  });

  test("missing message is prompted in a TTY session with manual selection", async () => {
    const asked = await executeInTty(root, { patch: "@fixture/foo", yes: true }, { [MESSAGE_PROMPT]: "fix: prompted" });

    expect(asked).toEqual({ confirm: [], multiselect: [], text: [MESSAGE_PROMPT] });
    const [stone] = readStones();
    expect(stone?.message).toBe("fix: prompted");
    expect(stone?.patch).toEqual(["@fixture/foo"]);
  });

  test("invalid --bump type fails with a clear error", async () => {
    const ctx = makeCtx(config, { all: true, bump: "dependency", message: "release: x", yes: true });

    await expect(runCommand(version, ctx)).rejects.toThrow('Invalid bump type "dependency"');
  });

  test.each(UNCONFIRMED_SELECTIONS)(
    "$label is rejected without a stone when interactive is $interactive",
    async ({ args, error, interactive }) => {
      await expect(runCommand(version, makeCtx(config, args, { interactive }))).rejects.toThrow(error);
      expect(readStones()).toEqual([]);
    },
  );

  test("--bump combined with per-bump lists is rejected", async () => {
    const ctx = makeCtx(config, { bump: "patch", message: "release: x", patch: "@fixture/foo", yes: true });

    await expect(runCommand(version, ctx)).rejects.toThrow(
      "--bump cannot be combined with --major, --minor, or --patch",
    );
  });

  test("message positional still works for the direct path", async () => {
    const ctx = makeCtx(
      config,
      { patch: "@fixture/bar", yes: true },
      { interactive: false, positionals: { message: "fix: bar" } },
    );

    await runCommand(version, ctx);

    const [stone] = readStones();
    expect(stone?.message).toBe("fix: bar");
    expect(stone?.patch).toEqual(["@fixture/bar"]);
  });

  test("headless flag-only invocation without --yes creates a stone when stdout is not a TTY", async () => {
    const { exitCode, stderr, stdout } = await runSis(
      ["version", "--all", "--bump", "patch", "--message", "release: headless"],
      { cwd: root },
    );

    expect(exitCode).toBe(0);
    expect(`${stdout}\n${stderr}`).toContain("created");
    const [stone] = readStones();
    expect(stone?.message).toBe("release: headless");
    expect([...(stone?.patch ?? [])].sort()).toEqual(["@fixture/bar", "@fixture/foo"]);
  });

  test("message-only invocation without a TTY routes to the direct path instead of the multiselect", async () => {
    const { exitCode, stderr, stdout } = await runSis(["version", "--message", "release: headless"], { cwd: root });

    expect(exitCode).toBe(2);
    expect(`${stdout}\n${stderr}`).toContain("At least one of --major");
    expect(`${stdout}\n${stderr}`).not.toContain("Select packages");
    expect(readStones()).toEqual([]);
  });

  test("message with package selection and no TTY creates the stone without prompt output", async () => {
    const { exitCode, stderr, stdout } = await runSis(
      ["version", "--message", "release: headless direct", "--patch", "@fixture/foo"],
      { cwd: root },
    );

    expect(exitCode).toBe(0);
    expect(`${stdout}\n${stderr}`).not.toContain("Select packages");
    expect(`${stdout}\n${stderr}`).not.toContain("Create this stone?");
    const [stone] = readStones();
    expect(stone?.message).toBe("release: headless direct");
    expect(stone?.patch).toEqual(["@fixture/foo"]);
  });

  test.each(["--patch @fixture/foo", "--bump patch --yes"])("%s without a message or TTY fails fast", async (flags) => {
    const { exitCode, stderr, stdout } = await runSis(["version", ...flags.split(" ")], { cwd: root });

    expect(exitCode).not.toBe(0);
    expect(`${stdout}\n${stderr}`).toContain("Message is required");
    expect(readStones()).toEqual([]);
  });

  test("--all without --bump exits nonzero with closed stdin", async () => {
    const { exitCode, stderr, stdout } = await runSis(["version", "--all", "--message", "release: x"], { cwd: root });

    expect(exitCode).not.toBe(0);
    expect(`${stdout}\n${stderr}`).toContain("--all requires a valid --bump");
  });

  test("supplied empty bump and package lists fail before mode dispatch", async () => {
    const cases: Array<[CtxArgs, string]> = [
      [{ bump: "   ", message: "release: x" }, "--bump cannot be empty"],
      [{ message: "release: x", patch: "   " }, "--patch must contain one or more non-empty package names"],
      [{ message: "release: x", minor: "@fixture/foo,  " }, "--minor must contain one or more non-empty package names"],
    ];

    for (const [args, message] of cases) {
      await expect(runCommand(version, makeCtx(config, args))).rejects.toThrow(message);
    }
  });

  test("deduplicates repeated packages within a bump list", async () => {
    const ctx = makeCtx(config, { message: "fix: foo", patch: " @fixture/foo, @fixture/foo ", yes: true });

    await runCommand(version, ctx);

    const [stone] = readStones();
    expect(stone?.patch).toEqual(["@fixture/foo"]);
  });

  test("rejects packages assigned to more than one bump group", async () => {
    const ctx = makeCtx(config, { major: "@fixture/foo", message: "release: foo", patch: "@fixture/foo", yes: true });

    await expect(runCommand(version, ctx)).rejects.toThrow(
      'Package "@fixture/foo" cannot be assigned to both --major and --patch',
    );
    expect(readStones()).toEqual([]);
  });

  test("rejects --from-commits with manual selections, --all, or messages", async () => {
    const conflictingArgs: CtxArgs[] = [
      { bump: "patch", fromCommits: true },
      { all: true, fromCommits: true },
      { fromCommits: true, major: "@fixture/foo" },
      { fromCommits: true, message: "release: x" },
    ];

    for (const args of conflictingArgs) {
      await expect(runCommand(version, makeCtx(config, args))).rejects.toThrow("--from-commits cannot be combined");
    }

    const positionalMessageCtx = makeCtx(
      config,
      { fromCommits: true },
      { interactive: false, positionals: { message: "release: x" } },
    );
    await expect(runCommand(version, positionalMessageCtx)).rejects.toThrow("--from-commits cannot be combined");
  });

  test.each([
    [["--from-commits", "--bump", "patch"], "--from-commits cannot be combined"],
    [["release: x", "--message", "release: y", "--patch", "@fixture/foo"], "Message cannot be provided both"],
    [["--bump", " ", "--message", "release: x"], "--bump cannot be empty"],
    [["--filter", " ", "--message", "release: x", "--patch", "@fixture/foo"], "--filter cannot be empty"],
    [["--tag", " ", "--message", "release: x", "--patch", "@fixture/foo"], "--tag cannot be empty"],
    [["--message", " ", "--patch", "@fixture/foo"], "Message cannot be empty"],
    [["--tag", "Not A Tag", "--message", "release: x", "--patch", "@fixture/foo"], "--tag must be a supported"],
    [["--bump", "huge", "--all", "--message", "release: x"], 'Invalid bump type "huge"'],
    [["--all", "--bump", "patch", "--patch", "@fixture/foo", "--message", "release: x"], "--bump cannot be combined"],
  ])("CLI exits 2 for the flag conflict or invalid value in %j", async (args, message) => {
    const { exitCode, stderr } = await runSis(["version", ...args, "--yes"], { cwd: root });

    expect(exitCode).toBe(2);
    expect(stderr).toContain(message);
    expect(readStones()).toEqual([]);
  });

  test.each([
    [["--patch", "@fixture/missing"], "Unknown packages: @fixture/missing"],
    [["--patch", "@fixture/bar", "--filter", "foo"], 'Packages do not match --filter "foo": @fixture/bar'],
  ])("CLI keeps exit 1 for a selection naming unknown or filtered packages: %j", async (args, message) => {
    const { exitCode, stderr } = await runSis(["version", ...args, "--message", "release: x", "--yes"], { cwd: root });

    expect(exitCode).toBe(1);
    expect(stderr).toContain(message);
    expect(readStones()).toEqual([]);
  });

  test("CLI keeps exit 1 for a selection naming an ignored package", async () => {
    config.set("ignore", ["@fixture/bar"]);

    const { exitCode, stderr } = await runSis(
      ["version", "--patch", "@fixture/bar", "--message", "release: x", "--yes"],
      { cwd: root },
    );

    expect(exitCode).toBe(1);
    expect(stderr).toContain("Packages are excluded by config.ignore: @fixture/bar");
    expect(readStones()).toEqual([]);
  });

  test("accepts --fromCommits with filter, normalized tag, dryRun, and yes, then fails fast without a baseline", async () => {
    const ctx = makeCtx(config, { dryRun: true, filter: "foo", fromCommits: true, tag: " beta ", yes: true });

    await expect(runCommand(version, ctx)).rejects.toThrow("No release baseline recorded");
    expect(readStones()).toEqual([]);
  });

  test("--fromCommits with a recorded baseline reports no conventional commits instead of failing", async () => {
    initRepository(root, { commit: "chore: initialize fixture" });
    const baseCommit = await git(root, "rev-parse", "HEAD");
    config.set("lastStone", { commit: baseCommit, date: "2026-07-28" });

    const ctx = makeCtx(config, { fromCommits: true, yes: true });

    await expect(runCommand(version, ctx)).resolves.toEqual([{ dryRun: false, stones: [] }]);
    expect(readStones()).toEqual([]);
  });

  test.each([
    ["trims a single message source and optional description", "  More detail  ", "  fix: foo  ", "More detail"],
    ["normalizes a whitespace-only optional description to undefined", "   ", "fix: foo", undefined],
  ])("%s", async (_name, description, message, expected) => {
    const ctx = makeCtx(
      config,
      { patch: "@fixture/foo", yes: true },
      { interactive: false, positionals: { description, message } },
    );

    await runCommand(version, ctx);

    const [stone] = readStones();
    expect(stone?.message).toBe("fix: foo");
    expect(stone?.description).toBe(expected);
  });

  test("rejects whitespace messages and simultaneous positional and flag messages", async () => {
    await expect(
      runCommand(version, makeCtx(config, { message: "   ", patch: "@fixture/foo", yes: true })),
    ).rejects.toThrow("Message cannot be empty");

    const duplicateMessageCtx = makeCtx(
      config,
      { message: "flag message", patch: "@fixture/foo", yes: true },
      { interactive: false, positionals: { message: "positional message" } },
    );
    await expect(runCommand(version, duplicateMessageCtx)).rejects.toThrow(
      "Message cannot be provided both positionally and with --message",
    );
  });

  test("filter constrains explicit per-package selections", async () => {
    const ctx = makeCtx(config, { filter: "foo", message: "fix: bar", patch: "@fixture/bar", yes: true });

    await expect(runCommand(version, ctx)).rejects.toThrow('Packages do not match --filter "foo": @fixture/bar');
    expect(readStones()).toEqual([]);
  });

  test("empty and mismatched filters fail", async () => {
    const emptyFilterCtx = makeCtx(config, {
      all: true,
      bump: "patch",
      filter: "   ",
      message: "release: x",
      yes: true,
    });
    await expect(runCommand(version, emptyFilterCtx)).rejects.toThrow("--filter cannot be empty");

    const mismatchCtx = makeCtx(config, {
      all: true,
      bump: "patch",
      filter: "missing",
      message: "release: x",
      yes: true,
    });
    await expect(runCommand(version, mismatchCtx)).rejects.toThrow("No packages found matching the criteria");
  });

  test("plain interactive mode applies filter choices and preserves tag", async () => {
    const asked = await executeInTty(root, { filter: "foo", message: "fix: foo", tag: " beta " });

    expect([...new Set(asked.multiselect.flat())]).toEqual(["@fixture/foo"]);
    expect(asked.text).toEqual([DESCRIPTION_PROMPT]);
    expect(asked.confirm).toEqual([CONFIRM_PROMPT]);
    const [stone] = readStones();
    expect(stone).toMatchObject({ message: "fix: foo", patch: ["@fixture/foo"], tag: "beta" });
  });
});
