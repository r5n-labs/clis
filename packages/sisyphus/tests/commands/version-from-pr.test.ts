import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { git, runProcess } from "@r5n/cli-core/testing";
import { runSis } from "../helpers/cli";
import { createPrFixture, type PrFixture, readPrStones, runPr } from "../helpers/pull-request";

const fixtures: PrFixture[] = [];
const GITHUB_FILE_LIMIT = 3000;
const FILES_OVER_ONE_PAGE = 31;
const SHORT_HASH_LENGTH = 7;
const USAGE_EXIT_CODE = 2;
const PACKAGE_ROOT = resolve(import.meta.dir, "../..");
const PROMPTS_PATH = Bun.resolveSync("@clack/prompts", PACKAGE_ROOT);
const CLI_FACTORY_PATH = join(PACKAGE_ROOT, "src/commands/index.ts");
const RESULT_MARKER = "PR_TTY_RESULT:";

type TtyOutcome = { exitCode: number; output: string; prompts: { kind: string; message: string }[] };

function providerCalls(f: PrFixture): string[] {
  return readFileSync(join(f.root, "provider-calls"), "utf8").split("\n").filter(Boolean);
}

async function fixture(provider: "github" | "gitlab" = "github"): Promise<PrFixture> {
  const value = await createPrFixture(provider);
  fixtures.push(value);
  return value;
}

afterEach(() => {
  for (const value of fixtures.splice(0)) {
    value.server?.stop(true);
    rmSync(value.root, { force: true, recursive: true });
  }
});

async function runPrInTty(f: PrFixture, args: string[] = []): Promise<TtyOutcome> {
  writeFileSync(join(f.root, "response.json"), JSON.stringify(f.response));
  const argv = ["version", "--from-pr", "--url", f.response.pr.html_url, ...args];
  const source = `
    import { mock } from "bun:test";
    const original = { ...await import(${JSON.stringify(PROMPTS_PATH)}) };
    const prompts = [];
    const record = (kind) => async ({ message, options }) => {
      prompts.push({ kind, message });
      if (kind === "confirm") return true;
      if (kind === "text") return "";
      return kind === "select" ? options[0]?.value : options.map((option) => option.value);
    };
    mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({
      ...original,
      confirm: record("confirm"),
      multiselect: record("multiselect"),
      select: record("select"),
      text: record("text"),
    }));
    Object.defineProperty(process.stdin, "isTTY", { value: true });
    Object.defineProperty(process.stdout, "isTTY", { value: true });
    const { createSisyphusCli } = await import(${JSON.stringify(CLI_FACTORY_PATH)});
    const exitCode = await createSisyphusCli().run(${JSON.stringify(argv)});
    process.stdout.write(${JSON.stringify(RESULT_MARKER)} + JSON.stringify({ exitCode, prompts }) + "\\n");
  `;
  const { exitCode, stderr, stdout } = await runProcess([process.execPath, "--eval", source], {
    cwd: f.root,
    env: f.env,
  });
  const line = stdout.split("\n").find((candidate) => candidate.startsWith(RESULT_MARKER));
  if (exitCode !== 0 || !line) throw new Error(`version --from-pr in a TTY failed (${exitCode}): ${stderr.trim()}`);
  return { ...(JSON.parse(line.slice(RESULT_MARKER.length)) as Omit<TtyOutcome, "output">), output: stdout + stderr };
}

describe("PR stones from provider files", () => {
  test("includes a workspace first changed on a later GitHub files page", async () => {
    const f = await fixture();
    f.response.files = Array.from({ length: FILES_OVER_ONE_PAGE }, (_, index) => ({
      filename: index === FILES_OVER_ONE_PAGE - 1 ? "packages/bar/index.ts" : `packages/foo/${index}.ts`,
      status: "modified",
    }));

    const result = await runPr(f, ["--bump", "patch"]);

    expect(result.exitCode).toBe(0);
    expect(result.stones[0]?.patch).toEqual(["@fixture/foo", "@fixture/bar"]);
    expect(result.stones[0]?.commits?.[0]?.packages).toEqual(["@fixture/foo", "@fixture/bar"]);
  });

  test("refuses GitHub's total file cap before writing release input", async () => {
    const f = await fixture();
    f.response.files = Array.from({ length: GITHUB_FILE_LIMIT }, (_, index) => ({
      filename: `packages/foo/${index}.ts`,
      status: "modified",
    }));
    const original = readFileSync(join(f.root, ".sisyphus/config.json"), "utf8");

    const result = await runPr(f, ["--bump", "patch"]);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("GitHub file limit");
    expect(result.stones).toEqual([]);
    expect(readFileSync(join(f.root, ".sisyphus/config.json"), "utf8")).toBe(original);
  });

  test("refuses GitLab overflow before writing release input", async () => {
    const f = await fixture("gitlab");
    f.response.overflow = true;
    const original = readFileSync(join(f.root, ".sisyphus/config.json"), "utf8");

    const result = await runPr(f, ["--bump", "patch"]);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("GitLab file list is incomplete");
    expect(result.stones).toEqual([]);
    expect(readFileSync(join(f.root, ".sisyphus/config.json"), "utf8")).toBe(original);
  });

  for (const provider of ["github", "gitlab"] as const) {
    test(`${provider} retains both cross-workspace rename endpoints`, async () => {
      const f = await fixture(provider);
      f.response.files = [
        { filename: "packages/bar/moved.ts", previous_filename: "packages/foo/moved.ts", status: "renamed" },
      ];
      f.response.changes = [
        { new_path: "packages/bar/moved.ts", old_path: "packages/foo/moved.ts", renamed_file: true },
      ];

      const result = await runPr(f, ["--bump", "patch"]);

      expect(result.exitCode).toBe(0);
      expect([...(result.stones[0]?.patch ?? [])].sort()).toEqual(["@fixture/bar", "@fixture/foo"]);
      expect([...(result.stones[0]?.commits?.[0]?.packages ?? [])].sort()).toEqual(["@fixture/bar", "@fixture/foo"]);
    });

    test.each(["line\nbreak", " space "])(`${provider} preserves exact workspace path bytes: %j`, async (directory) => {
      const f = await fixture(provider);
      const path = join(f.root, directory);
      mkdirSync(path);
      writeFileSync(join(path, "package.json"), JSON.stringify({ name: "@fixture/unusual", version: "1.0.0" }));
      writeFileSync(
        join(f.root, "package.json"),
        JSON.stringify({ private: true, workspaces: ["packages/*", directory] }),
      );
      const filename = `${directory}/index.ts`;
      f.response.files = [{ filename, status: "added" }];
      f.response.changes = [{ new_path: filename, old_path: filename, renamed_file: false }];

      const result = await runPr(f, ["--bump", "patch"]);

      expect(result.exitCode).toBe(0);
      expect(result.stones[0]?.patch).toEqual(["@fixture/unusual"]);
    });

    test(`${provider} retains ordinary additions and deletions without duplicate packages`, async () => {
      const f = await fixture(provider);
      f.response.files = [
        { filename: "packages/foo/added.ts", status: "added" },
        { filename: "packages/bar/deleted.ts", status: "removed" },
      ];
      f.response.changes = [
        { new_path: "packages/foo/added.ts", old_path: "packages/foo/added.ts", renamed_file: false, new_file: true },
        {
          new_path: "packages/bar/deleted.ts",
          old_path: "packages/bar/deleted.ts",
          renamed_file: false,
          deleted_file: true,
        },
      ];

      const result = await runPr(f, ["--bump", "patch"]);

      expect(result.exitCode).toBe(0);
      expect(result.stones[0]?.patch).toEqual(["@fixture/foo", "@fixture/bar"]);
    });

    test.each(["transport", "empty", "malformed", "missing rename source"])(
      `${provider} refuses unreliable changed files: %s`,
      async (failure) => {
        const f = await fixture(provider);
        const original = readFileSync(join(f.root, ".sisyphus/config.json"), "utf8");
        if (failure === "transport") f.response.failFiles = true;
        if (failure === "empty") {
          f.response.files = [];
          f.response.changes = [];
        }
        if (failure === "malformed") {
          f.response.files.push({ filename: 42, status: "modified" });
          f.response.changes.push({ new_path: 42, old_path: "packages/bar/bad.ts", renamed_file: false });
        }
        if (failure === "missing rename source") {
          f.response.files = [{ filename: "packages/bar/moved.ts", status: "renamed" }];
          f.response.changes = [{ new_path: "packages/bar/moved.ts", renamed_file: true }];
        }

        const result = await runPr(f, ["--bump", "patch"]);

        expect(result.exitCode).toBe(1);
        expect(result.output).toMatch(/Could not determine changed files|Failed to fetch .* files/);
        expect(result.stones).toEqual([]);
        expect(readFileSync(join(f.root, ".sisyphus/config.json"), "utf8")).toBe(original);
      },
    );
  }
});

describe("PR bump selection", () => {
  test.each([
    ["snapshot", 'Invalid bump type "snapshot"'],
    ["dependency", 'Invalid bump type "dependency"'],
    ["", "--bump cannot be empty"],
  ])("rejects unsupported explicit bump %j as a usage error before any provider call", async (bump, message) => {
    const f = await fixture();
    const original = readFileSync(join(f.root, ".sisyphus/config.json"), "utf8");

    const result = await runPr(f, ["--bump", bump]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.output).toContain(message);
    expect(result.stones).toEqual([]);
    expect(providerCalls(f)).toEqual([]);
    expect(readFileSync(join(f.root, ".sisyphus/config.json"), "utf8")).toBe(original);
  });

  test("an undetermined bump exits 1 with a hint naming --bump instead of prompting", async () => {
    const f = await fixture();
    f.response.pr.title = "Update both packages";

    const result = await runPr(f, ["--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      message: "Cannot determine the bump type of this pull request",
    });
    expect(JSON.parse(result.stdout).error.hint).toContain("--bump");
    expect(result.stones).toEqual([]);
  });

  test("in a terminal an undetermined bump exits 1 without asking for a bump or packages", async () => {
    const f = await fixture();
    f.response.pr.title = "Update both packages";

    const outcome = await runPrInTty(f);

    expect(outcome.exitCode).toBe(1);
    expect(outcome.output).toContain("Cannot determine the bump type of this pull request");
    expect(outcome.output).toContain("--bump");
    expect(outcome.prompts).toEqual([]);
    expect(readPrStones(f)).toEqual([]);
  });

  test("in a terminal an explicit bump only asks to confirm the stone for every affected package", async () => {
    const f = await fixture();

    const outcome = await runPrInTty(f, ["--bump", "patch"]);

    expect(outcome.exitCode).toBe(0);
    expect(outcome.prompts).toEqual([{ kind: "confirm", message: "Create this stone?" }]);
    expect(readPrStones(f).map((stone) => stone.patch)).toEqual([["@fixture/foo", "@fixture/bar"]]);
  });

  test("--dry-run previews the stone without writing it", async () => {
    const result = await runPr(await fixture(), ["--bump", "minor", "--dry-run", "--json"]);

    expect(result.exitCode).toBe(0);
    const document = JSON.parse(result.stdout);
    expect(document).toMatchObject({ pr: { number: 7 }, status: "dry-run" });
    expect(document.stone.minor).toEqual(["@fixture/foo", "@fixture/bar"]);
    expect(result.stones).toEqual([]);
  });

  test("--message replaces the pull request title as the stone message", async () => {
    const result = await runPr(await fixture(), ["--bump", "patch", "--message", "fix: steady the boulder"]);

    expect(result.exitCode).toBe(0);
    expect(result.stones[0]?.message).toBe("fix: steady the boulder");
  });

  test.each(["major", "minor", "patch"] as const)("persists the explicit %s bump", async (bump) => {
    const result = await runPr(await fixture(), ["--bump", bump]);

    expect(result.exitCode).toBe(0);
    expect(result.stones[0]?.[bump]).toEqual(["@fixture/foo", "@fixture/bar"]);
  });
});

describe("PR persisted commit selection", () => {
  test.each(["all", "narrowed"])("preserves %s selected commit metadata", async (selection) => {
    const narrowed = selection === "narrowed";
    const f = await fixture();
    const sharedSubject = "feat: shared change";
    const sharedBody = "Shared implementation detail";
    for (const name of ["foo", "bar"]) writeFileSync(join(f.root, `packages/${name}/shared.ts`), "export {};\n");
    await git(f.root, "add", "packages");
    await git(f.root, "commit", "-m", sharedSubject, "-m", sharedBody);
    const sharedHash = await git(f.root, "rev-parse", "HEAD");
    const barSubject = "fix: bar only";
    writeFileSync(join(f.root, "packages/bar/only.ts"), "export {};\n");
    await git(f.root, "add", "packages");
    await git(f.root, "commit", "-m", barSubject);
    const barHash = await git(f.root, "rev-parse", "HEAD");
    f.response.commits = [sharedHash, barHash];
    f.response.pr.merge_commit_sha = barHash;

    const result = await runPr(f, ["--bump", "patch", ...(narrowed ? ["--packages", "@fixture/foo"] : [])]);

    expect(result.exitCode).toBe(0);
    expect([...(result.stones[0]?.patch ?? [])].sort()).toEqual(
      narrowed ? ["@fixture/foo"] : ["@fixture/bar", "@fixture/foo"],
    );
    expect(result.stones[0]?.commits?.map((commit) => ({ ...commit, packages: [...commit.packages].sort() }))).toEqual([
      {
        body: sharedBody,
        hash: sharedHash.slice(0, SHORT_HASH_LENGTH),
        message: "shared change",
        packages: narrowed ? ["@fixture/foo"] : ["@fixture/bar", "@fixture/foo"],
        subject: sharedSubject,
        type: "feat",
      },
      ...(narrowed
        ? []
        : [
            {
              hash: barHash.slice(0, SHORT_HASH_LENGTH),
              message: "bar only",
              packages: ["@fixture/bar"],
              subject: barSubject,
              type: "fix",
            },
          ]),
    ]);
  });
});

describe("PR skips", () => {
  for (const provider of ["github", "gitlab"] as const) {
    test(`${provider} reports a merged root-only PR as skipped with exit 0`, async () => {
      const f = await fixture(provider);
      f.response.files = [{ filename: "README.md", status: "modified" }];
      f.response.changes = [{ new_path: "README.md", old_path: "README.md", renamed_file: false }];

      const result = await runPr(f, ["--json"]);

      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({
        pr: { number: 7 },
        reason: { code: "no-affected-packages" },
        status: "skipped",
      });
      expect(result.stones).toEqual([]);
    });
  }

  test("an explicit package filter on a root-only PR still fails", async () => {
    const f = await fixture();
    f.response.files = [{ filename: "README.md", status: "modified" }];

    const result = await runPr(f, ["--packages", "@fixture/foo"]);

    expect(result.exitCode).toBe(1);
    expect(result.output).toContain("No packages affected by this PR");
    expect(result.stones).toEqual([]);
  });

  test("reports a label skip and a created stone as distinct JSON statuses", async () => {
    const skipped = await fixture();
    skipped.response.pr.labels = [{ name: "skip-stone" }];
    const created = await fixture();

    const skippedResult = await runPr(skipped, ["--json", "--bump", "patch"]);
    const createdResult = await runPr(created, ["--json", "--bump", "patch"]);

    expect(skippedResult.exitCode).toBe(0);
    expect(JSON.parse(skippedResult.stdout)).toMatchObject({ reason: { code: "skip-label" }, status: "skipped" });
    expect(skippedResult.stones).toEqual([]);
    expect(createdResult.exitCode).toBe(0);
    const document = JSON.parse(createdResult.stdout);
    expect(document.status).toBe("created");
    expect(createdResult.stones.map((stone) => stone.id)).toEqual([document.stoneId]);
  });
});

describe("version --from-pr flag rules", () => {
  test.each([
    [["--all"], "--all"],
    [["--major", "@fixture/foo"], "--major"],
    [["--minor", "@fixture/foo"], "--minor"],
    [["--patch", "@fixture/foo"], "--patch"],
    [["--filter", "foo"], "--filter"],
    [["--tag", "beta"], "--tag"],
    [["--from-commits"], "--from-commits"],
    [["fix: positional"], "a positional message"],
    [["fix: positional", "details"], "a positional description"],
  ])("--from-pr with %j exits 2 before any provider call", async (extra, flag) => {
    const f = await fixture();
    writeFileSync(join(f.root, "response.json"), JSON.stringify(f.response));

    const result = await runSis(["version", "--from-pr", "--url", f.response.pr.html_url, "--yes", ...extra], {
      cwd: f.root,
      env: f.env,
    });

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stderr).toContain("--from-pr cannot be combined with");
    expect(result.stderr).toContain(flag);
    expect(providerCalls(f)).toEqual([]);
  });

  test.each([
    [["--url", "https://github.com/current/project/pull/7"], "--url requires --from-pr"],
    [["--packages", "@fixture/foo"], "--packages requires --from-pr"],
  ])("%j without --from-pr exits 2", async (extra, message) => {
    const f = await fixture();

    const result = await runSis(["version", "--patch", "@fixture/foo", "--message", "fix: x", "--yes", ...extra], {
      cwd: f.root,
      env: f.env,
    });

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(result.stderr).toContain(message);
    expect(providerCalls(f)).toEqual([]);
  });
});
