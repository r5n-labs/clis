import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, runProcess } from "@r5n/cli-core/testing";
import { runSis } from "../helpers/cli";
import {
  CHANGELOG_FILE,
  commitPaths,
  type Fixture,
  makeConfig,
  PACKAGE_FILE,
  PACKAGE_NAME,
  releaseFixtureFactory,
  STONE_FILE,
} from "../helpers/release-orchestrator";

const ROLL_HELPER_PATH = resolve(import.meta.dir, "../helpers/roll.ts");
const HELPERS_PATH = resolve(import.meta.dir, "../helpers/release-orchestrator.ts");
const PROMPTS_PATH = Bun.resolveSync("@clack/prompts", resolve(import.meta.dir, "../.."));
const CONFIG_FILE = ".sisyphus/config.json";
const SECOND_STONE = ".sisyphus/stones/0002-testtest.json";
const ORIGINAL_HISTORY = "# Changelog\r\n\r\nOlder release: café  \r\n";

describe("command mutation and prompt lifecycle", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setupFixture(true);
  });

  function run(args: string[], source?: string) {
    return source
      ? runProcess([process.execPath, "--eval", source], { cwd: fixture.root })
      : runSis(args, { cwd: fixture.root });
  }

  function snapshot(files: string[]) {
    return files.map((file) => readFileSync(join(fixture.root, file)));
  }

  function stoneFiles() {
    return readdirSync(join(fixture.root, ".sisyphus/stones")).sort();
  }

  function addSecondStone() {
    writeFileSync(
      join(fixture.root, SECOND_STONE),
      JSON.stringify({ id: "0002-testtest", message: "second", minor: [PACKAGE_NAME] }),
    );
  }

  test.each(["delete", "merge"])("stone %s rejects unsupported preview options before mutation", async (command) => {
    addSecondStone();
    const files = [STONE_FILE, SECOND_STONE, CONFIG_FILE];
    const original = snapshot(files);
    const args =
      command === "delete"
        ? ["stone", "0001-testtest", "--delete", "--dry-run"]
        : ["stone", "0001-testtest", "0002-testtest", "--merge", "-m", "combined", "--delete", "--dry-run"];
    const result = await run(args);
    expect(result.exitCode).toBe(2);
    expect(result.stderr + result.stdout).toContain("Unknown option: --dry-run");
    expect(snapshot(files)).toEqual(original);
    expect(stoneFiles()).toEqual(["0001-testtest.json", "0002-testtest.json"]);
  });

  test.each(["delete", "merge"])("stone %s still supports explicit valid mutation", async (command) => {
    addSecondStone();
    const second = readFileSync(join(fixture.root, SECOND_STONE));
    const args =
      command === "delete"
        ? ["stone", "0001-testtest", "--delete"]
        : ["stone", "0001-testtest", "0002-testtest", "--merge", "-m", "combined", "--delete"];
    const result = await run(args);
    expect(result.exitCode).toBe(0);
    expect(existsSync(join(fixture.root, STONE_FILE))).toBe(false);
    if (command === "delete") {
      expect(stoneFiles()).toEqual(["0002-testtest.json"]);
      expect(readFileSync(join(fixture.root, SECOND_STONE))).toEqual(second);
      return;
    }
    expect(existsSync(join(fixture.root, SECOND_STONE))).toBe(false);
    const mergedFiles = stoneFiles();
    expect(mergedFiles).toHaveLength(1);
    const merged = JSON.parse(readFileSync(join(fixture.root, ".sisyphus/stones", mergedFiles[0] ?? ""), "utf8"));
    expect(merged.message).toBe("combined");
    expect(merged.minor).toEqual([PACKAGE_NAME]);
  });

  async function prepareDryRun() {
    const config = makeConfig(fixture.root);
    config.set("changelog", { ...config.get("changelog"), root: true });
    writeFileSync(join(fixture.root, CHANGELOG_FILE), ORIGINAL_HISTORY);
    await commitPaths(fixture.root, "prepare the dry run", "-A");
    return {
      bytes: snapshot([CHANGELOG_FILE, PACKAGE_FILE, STONE_FILE, CONFIG_FILE]),
      head: await git(fixture.root, "rev-parse", "HEAD"),
      status: await git(fixture.root, "status", "--porcelain"),
    };
  }

  async function expectRestored(before: Awaited<ReturnType<typeof prepareDryRun>>) {
    expect(snapshot([CHANGELOG_FILE, PACKAGE_FILE, STONE_FILE, CONFIG_FILE])).toEqual(before.bytes);
    expect(existsSync(join(fixture.root, "CHANGELOG.md"))).toBe(false);
    expect(await git(fixture.root, "status", "--porcelain")).toBe(before.status);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(before.head);
    expect(await git(fixture.root, "tag", "--list")).toBe("");
    expect(existsSync(join(fixture.root, ".git/sisyphus/release/active.json"))).toBe(false);
  }

  test.each([{ flags: [] }, { flags: ["--yes"] }, { flags: ["--json"] }])(
    "non-interactive dry run %j writes no changelog and keeps the original bytes",
    async ({ flags }: { flags: readonly string[] }) => {
      const before = await prepareDryRun();
      const result = await run(["roll", "--dry-run", "--changelog", "--no-npm", "--no-create-release", ...flags]);
      expect(result.exitCode).toBe(0);
      await expectRestored(before);
      if (!flags.includes("--json")) {
        expect(result.stdout).toContain(CHANGELOG_FILE);
        return;
      }
      const report = JSON.parse(result.stdout) as { changelogs: { entry: string; file: string }[]; mode: string };
      expect(report.mode).toBe("dry-run");
      expect(report.changelogs.map((changelog) => changelog.file).sort()).toEqual(["CHANGELOG.md", CHANGELOG_FILE]);
      expect(report.changelogs.every((changelog) => changelog.entry.includes("1.0.1"))).toBe(true);
    },
  );

  test("an interactive dry run renders changelogs without asking anything", async () => {
    const before = await prepareDryRun();
    const source = `
      import { mock } from "bun:test";
      const original = { ...await import(${JSON.stringify(PROMPTS_PATH)}) };
      let prompts = 0;
      const count = () => {
        prompts++;
        throw new Error("Unexpected prompt");
      };
      mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({ ...original, confirm: count, select: count, text: count }));
      Object.defineProperty(process.stdin, "isTTY", { value: true });
      Object.defineProperty(process.stdin, "setRawMode", { value: () => process.stdin });
      Object.defineProperty(process.stdout, "isTTY", { value: true });
      const { runRoll } = await import(${JSON.stringify(ROLL_HELPER_PATH)});
      const { makeConfig } = await import(${JSON.stringify(HELPERS_PATH)});
      await runRoll(makeConfig(process.cwd()), { changelog: true, createRelease: false, dryRun: true, npm: false, yes: false });
      process.stdout.write("RESULT:" + JSON.stringify({ prompts }) + "\\n");
    `;
    const result = await run([], source);
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`RESULT:${JSON.stringify({ prompts: 0 })}`);
    await expectRestored(before);
  });
});
