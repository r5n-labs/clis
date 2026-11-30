import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createWorkspaceFixture } from "../helpers/workspace";

const CLI_PATH = join(import.meta.dir, "../../src/cli.ts");
const STONES_DIR = ".sisyphus/stones";
const GOOD_CHANGESET = '---\n"@fixture/foo": patch\n---\nGood change\n';
const EMPTY_CHANGESET = "---\n---\n";

let root: string;

beforeEach(async () => {
  root = createWorkspaceFixture([{ name: "@fixture/foo" }], "sisyphus-migrate-");
  await Bun.$`git init -q -b main && git -c user.name=F -c user.email=f@example.com commit -q --allow-empty -m init`
    .cwd(root)
    .env({ ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" })
    .quiet();
  mkdirSync(join(root, ".sisyphus"));
  writeFileSync(join(root, ".sisyphus/config.json"), "{}\n");
  mkdirSync(join(root, ".changeset"));
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

function changeset(name: string, content: string): void {
  writeFileSync(join(root, ".changeset", name), content);
}

function stoneFiles(): string[] {
  const directory = join(root, STONES_DIR);
  return existsSync(directory) ? readdirSync(directory) : [];
}

async function migrate(args: string[]) {
  const child = Bun.spawn([process.execPath, CLI_PATH, "migrate", "--json", ...args], {
    cwd: root,
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { document: JSON.parse(stdout), exitCode, stderr };
}

describe("migrate with empty and broken changesets", () => {
  test("skips an empty changeset with a note and migrates the others", async () => {
    changeset("empty.md", EMPTY_CHANGESET);
    changeset("good.md", GOOD_CHANGESET);

    const result = await migrate(["--yes"]);

    expect(result.exitCode).toBe(0);
    expect(result.document).toMatchObject({ planned: ["good.md"], skipped: ["empty.md"] });
    expect(result.document.created).toHaveLength(1);
    expect(result.stderr).toContain("Skipping empty changesets without package bumps: empty.md");
    expect(stoneFiles()).toHaveLength(1);
  });

  test("a dry run lists the skipped empty changesets", async () => {
    changeset("empty.md", EMPTY_CHANGESET);
    changeset("good.md", GOOD_CHANGESET);

    const result = await migrate(["--dry-run"]);

    expect(result.exitCode).toBe(0);
    expect(result.document).toMatchObject({ created: [], dryRun: true, planned: ["good.md"], skipped: ["empty.md"] });
    expect(stoneFiles()).toEqual([]);
  });

  test("stops on a broken changeset with its reason, even next to an empty one", async () => {
    changeset("empty.md", EMPTY_CHANGESET);
    changeset("good.md", GOOD_CHANGESET);
    changeset("broken.md", '---\n"@fixture/foo": [patch]\n---\nBroken\n');
    const config = readFileSync(join(root, ".sisyphus/config.json"), "utf8");

    const result = await migrate(["--yes"]);

    expect(result.exitCode).toBe(1);
    expect(result.document.error).toMatchObject({
      _tag: "InvalidChangeset",
      message: "Cannot migrate changesets:\nbroken.md: @fixture/foo has a list instead of a bump type",
    });
    expect(stoneFiles()).toEqual([]);
    expect(readFileSync(join(root, ".sisyphus/config.json"), "utf8")).toBe(config);
  });

  test("only empty changesets leave nothing to migrate", async () => {
    changeset("empty.md", EMPTY_CHANGESET);

    const result = await migrate(["--yes"]);

    expect(result.exitCode).toBe(1);
    expect(result.document.error).toMatchObject({
      _tag: "NoChangesets",
      hint: "Every changeset is empty: empty.md",
      message: "No changeset files to migrate",
    });
    expect(stoneFiles()).toEqual([]);
  });
});
