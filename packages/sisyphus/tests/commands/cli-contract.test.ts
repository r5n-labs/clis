import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { version as packageVersion } from "../../package.json";
import { createWorkspaceFixture } from "../helpers/workspace";

const CLI_PATH = join(import.meta.dir, "../../src/cli.ts");
const CONFIG_FILE = ".sisyphus/config.json";
const STONES_DIR = ".sisyphus/stones";
const USAGE_EXIT_CODE = 2;
const TERMINAL_COLUMNS = 120;

let root: string;

beforeEach(async () => {
  root = createWorkspaceFixture([{ name: "@fixture/foo" }, { name: "@fixture/bar" }], "sisyphus-cli-contract-");
  await git(["init", "-q", "-b", "main"]);
  await git(["config", "user.name", "Fixture"]);
  await git(["config", "user.email", "fixture@example.com"]);
  await git(["config", "commit.gpgsign", "false"]);
  await git(["add", "."]);
  await git(["commit", "-qm", "chore: initial"]);
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

async function git(args: string[]): Promise<string> {
  return (await Bun.$`git ${args}`.cwd(root).quiet()).stdout.toString().trim();
}

async function sis(args: string[]) {
  const child = Bun.spawn([process.execPath, CLI_PATH, ...args], {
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
  return { exitCode, stderr, stdout };
}

function writeConfig(text: string): void {
  mkdirSync(join(root, ".sisyphus"), { recursive: true });
  writeFileSync(join(root, CONFIG_FILE), text);
}

function readConfig(): Record<string, unknown> {
  return JSON.parse(readFileSync(join(root, CONFIG_FILE), "utf8"));
}

function stoneFiles(): string[] {
  const directory = join(root, STONES_DIR);
  return existsSync(directory) ? readdirSync(directory).sort() : [];
}

function writeStone(id: string, stone: Record<string, unknown>): void {
  mkdirSync(join(root, STONES_DIR), { recursive: true });
  writeFileSync(join(root, STONES_DIR, `${id}.json`), JSON.stringify({ id, ...stone }));
}

describe("broken config", () => {
  test("malformed JSON fails check --json instead of reporting defaults", async () => {
    writeConfig('{"ignore": ["@fixture/bar"],}');

    const result = await sis(["check", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error.message).toMatch(/^Cannot read config at \S+\/\.sisyphus\/config\.json: /);
  });

  test("a wrongly typed key stops version before it writes a stone", async () => {
    writeConfig('{"ignore": "@fixture/bar"}\n');

    const result = await sis(["version", "--bump", "patch", "--all", "--yes", "--message", "fix: everything"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("ignore must be an array of strings");
    expect(stoneFiles()).toEqual([]);
    expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe('{"ignore": "@fixture/bar"}\n');
  });

  test("stone commands refuse to run without a config and create nothing", async () => {
    const result = await sis(["stone", "list"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/No Sisyphus config found at \S+\/\.sisyphus\/config\.json/);
    expect(existsSync(join(root, ".sisyphus"))).toBe(false);
  });
});

describe("init", () => {
  test("first init records HEAD as the baseline and later runs keep it", async () => {
    const head = await git(["rev-parse", "HEAD"]);

    const created = await sis(["init", "--json"]);
    expect(created.exitCode).toBe(0);
    expect(JSON.parse(created.stdout)).toMatchObject({ status: "created" });
    expect(readConfig().lastStone).toMatchObject({ commit: head });

    await git(["commit", "-q", "--allow-empty", "-m", "chore: later"]);
    const merged = await sis(["init", "--force", "--npm"]);

    expect(merged.exitCode).toBe(0);
    expect(readConfig().lastStone).toMatchObject({ commit: head });
    expect(readConfig().release).toMatchObject({ npm: true });
  });

  test("setting flags on an existing config without --force fail and change nothing", async () => {
    await sis(["init"]);
    const before = readFileSync(join(root, CONFIG_FILE), "utf8");

    const result = await sis(["init", "--npm"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("--force");
    expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(before);
  });

  test("init on an existing config without flags reports it unchanged", async () => {
    await sis(["init"]);
    const before = readFileSync(join(root, CONFIG_FILE), "utf8");

    const result = await sis(["init", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ status: "unchanged" });
    expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(before);
  });

  test("--default needs --force and -d is no longer a reset shortcut", async () => {
    await sis(["init", "--npm"]);
    writeStone("0001-aaaaaaaa", { message: "fix: foo", patch: ["@fixture/foo"] });
    const before = readFileSync(join(root, CONFIG_FILE), "utf8");

    const guarded = await sis(["init", "--default"]);
    const shortcut = await sis(["init", "-d"]);

    expect(guarded.exitCode).toBe(1);
    expect(shortcut.exitCode).toBe(USAGE_EXIT_CODE);
    expect(readFileSync(join(root, CONFIG_FILE), "utf8")).toBe(before);

    const reset = await sis(["init", "--default", "--force"]);
    expect(reset.exitCode).toBe(0);
    expect(readConfig().release).toMatchObject({ npm: false });
    expect(readConfig().lastStone).toEqual(JSON.parse(before).lastStone);
    expect(stoneFiles()).toEqual(["0001-aaaaaaaa.json"]);
  });
});

describe("check", () => {
  test("reports a combined release that roll would reject while still exiting 0", async () => {
    await sis(["init"]);
    writeStone("0001-aaaaaaaa", { message: "fix: foo", patch: ["@fixture/foo"] });
    writeStone("0002-bbbbbbbb", { message: "feat: bar", minor: ["@fixture/bar"], tag: "beta" });

    const result = await sis(["check", "--json"]);

    expect(result.exitCode).toBe(0);
    const report = JSON.parse(result.stdout);
    expect(report.stones).toHaveLength(2);
    expect(report.release.releasable).toBe(false);
    expect(report.release.errors[0]).toContain("Pending stones conflict and cannot be released together");
  });

  test("reports a compatible combined release as releasable", async () => {
    await sis(["init"]);
    writeStone("0001-aaaaaaaa", { message: "fix: foo", patch: ["@fixture/foo"] });
    writeStone("0002-bbbbbbbb", { message: "feat: bar", minor: ["@fixture/bar"] });

    const report = JSON.parse((await sis(["check", "--json"])).stdout);

    expect(report.release).toMatchObject({ errors: [], releasable: true });
    expect(report.release.packages.map((pkg: { name: string }) => pkg.name).sort()).toEqual([
      "@fixture/bar",
      "@fixture/foo",
    ]);
  });
});

describe("migrate", () => {
  test("a changeset that fails to parse aborts the migration without stones", async () => {
    await sis(["init"]);
    mkdirSync(join(root, ".changeset"));
    writeFileSync(join(root, ".changeset/good.md"), '---\n"@fixture/foo": patch\n---\nGood change\n');
    writeFileSync(join(root, ".changeset/broken.md"), '---\n"@fixture/foo": enormous\n---\nBroken change\n');

    const result = await sis(["migrate", "--yes"]);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("broken.md");
    expect(stoneFiles()).toEqual([]);
  });

  test("running the migration twice does not duplicate stones", async () => {
    await sis(["init"]);
    mkdirSync(join(root, ".changeset"));
    writeFileSync(join(root, ".changeset/good.md"), '---\n"@fixture/foo": patch\n---\nGood change\n');

    const first = await sis(["migrate", "--yes", "--json"]);
    const second = await sis(["migrate", "--yes", "--json"]);

    expect(first.exitCode).toBe(0);
    expect(second.exitCode).toBe(0);
    expect(JSON.parse(first.stdout).created).toHaveLength(1);
    expect(JSON.parse(second.stdout)).toMatchObject({ alreadyMigrated: ["good.md"], created: [] });
    expect(stoneFiles()).toHaveLength(1);
  });
});

describe("actions init", () => {
  test("pins generated GitHub workflows to the running Sisyphus version", async () => {
    await git(["remote", "add", "origin", "https://github.com/acme/widgets.git"]);

    const result = await sis(["actions", "init", "--all", "--yes"]);

    expect(result.exitCode).toBe(0);
    for (const file of readdirSync(join(root, ".github/workflows"))) {
      const content = readFileSync(join(root, ".github/workflows", file), "utf8");
      expect(content).toContain(`@r5n/sisyphus@${packageVersion}`);
      expect(content).not.toContain("__SISYPHUS_VERSION__");
    }
  });

  test("--dry-run previews over existing workflows without --yes or writing", async () => {
    await git(["remote", "add", "origin", "https://github.com/acme/widgets.git"]);
    await sis(["actions", "init", "--all", "--yes"]);
    const [workflow] = readdirSync(join(root, ".github/workflows"));
    const path = join(root, ".github/workflows", workflow ?? "");
    writeFileSync(path, "local edits\n");

    const result = await sis(["actions", "init", "--all", "--dry-run", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).files.some((file: { exists: boolean }) => file.exists)).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("local edits\n");
  });

  test("the GitLab include leaves the host pipeline's stages alone", async () => {
    await git(["remote", "add", "origin", "https://gitlab.com/acme/widgets.git"]);

    const result = await sis(["actions", "init", "--all", "--yes"]);

    expect(result.exitCode).toBe(0);
    const include = Bun.YAML.parse(readFileSync(join(root, ".gitlab-ci-sisyphus.yml"), "utf8")) as Record<
      string,
      unknown
    >;
    expect(Object.keys(include)).not.toContain("stages");
    expect(result.stdout).toContain("stages:");
  });
});

describe("terminal detection", () => {
  test("a terminal on stdout with closed stdin does not count as interactive", async () => {
    await sis(["init"]);
    const chunks: string[] = [];
    const decoder = new TextDecoder();
    const child = Bun.spawn(["sh", "-c", `exec "${process.execPath}" "${CLI_PATH}" version </dev/null`], {
      cwd: root,
      terminal: {
        cols: TERMINAL_COLUMNS,
        data: (_terminal, data) => {
          chunks.push(decoder.decode(data));
        },
      },
    });

    const exitCode = await child.exited;
    child.terminal?.close();

    expect(exitCode).not.toBe(0);
    expect(chunks.join("")).toContain("message");
    expect(stoneFiles()).toEqual([]);
  });
});
