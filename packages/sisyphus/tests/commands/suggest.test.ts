import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { initRepository, isolatedGitEnv } from "@r5n/cli-core/testing";
import { version as packageVersion } from "../../package.json";
import { createSisyphusConfig } from "../../src/commands/config";
import { suggestNextCommands } from "../../src/commands/suggest";
import { runSis } from "../helpers/cli";

const RUNNING_VERSION = "9.9.9";
const OTHER_VERSION = "0.1.0";
const MAX_SUGGESTIONS = 3;
const EXECUTABLE_MODE = 0o755;
const BASELINE = { commit: "0123456789abcdef0123456789abcdef01234567", date: "2026-01-02T03:04:05.000Z" };

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

type FixtureOptions = {
  git?: "directory" | "gitdir-file" | "plain-file" | "none";
  config?: "none" | "empty-baseline" | "baseline" | "malformed";
  manifest?: "workspaces" | "single" | "none";
  stones?: number;
  ledger?: boolean;
  workflows?: Record<string, string>;
};

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}

function createFixture(options: FixtureOptions = {}): string {
  const root = mkdtempSync(join(tmpdir(), "sisyphus-suggest-"));
  roots.push(root);
  const gitDir = writeGit(root, options.git ?? "directory");

  const manifest = options.manifest ?? "workspaces";
  if (manifest !== "none") {
    const workspaces = manifest === "workspaces" ? { workspaces: ["packages/*"] } : {};
    write(join(root, "package.json"), `${JSON.stringify({ name: "fixture", private: true, ...workspaces })}\n`);
  }

  writeConfig(root, options.config ?? "none");
  for (let index = 1; index <= (options.stones ?? 0); index++) {
    const id = `000${index}-${"abcdefgh".slice(index - 1)}${"a".repeat(index - 1)}`;
    write(join(root, ".sisyphus/stones", `${id}.json`), JSON.stringify({ id, message: "fix: x", patch: ["foo"] }));
  }
  if (options.ledger && gitDir) write(join(gitDir, "sisyphus/release/active.json"), "{}\n");
  for (const [path, content] of Object.entries(options.workflows ?? {})) write(join(root, path), content);
  return root;
}

function writeGit(root: string, kind: NonNullable<FixtureOptions["git"]>): string | undefined {
  if (kind === "none") return undefined;
  if (kind === "directory") {
    initRepository(root);
    return join(root, ".git");
  }
  if (kind === "plain-file") {
    writeFileSync(join(root, ".git"), "not a gitdir pointer\n");
    return undefined;
  }
  const linked = join(root, "admin/worktrees/feature");
  mkdirSync(linked, { recursive: true });
  writeFileSync(join(root, ".git"), "gitdir: admin/worktrees/feature\n");
  return linked;
}

function writeConfig(root: string, kind: NonNullable<FixtureOptions["config"]>): void {
  if (kind === "none") return;
  const lastStone = kind === "baseline" ? BASELINE : { commit: "", date: "" };
  const content = kind === "malformed" ? '{"ignore": [}\n' : `${JSON.stringify({ lastStone })}\n`;
  write(join(root, ".sisyphus/config.json"), content);
}

function suggest(cwd: string, version = RUNNING_VERSION) {
  return suggestNextCommands({
    cli: { bin: "sis", name: "SISYPHUS", version },
    config: createSisyphusConfig(join(cwd, ".sisyphus/config.json")),
    cwd,
  });
}

function commands(cwd: string, version = RUNNING_VERSION): string[] {
  return suggest(cwd, version).map((suggestion) => suggestion.command);
}

const pinned = (version: string) => `steps:\n  - run: bun add --global @r5n/sisyphus@${version}\n`;

describe("suggestion hook", () => {
  test("returns an array synchronously, never a promise", () => {
    const result = suggest(createFixture());

    expect(Array.isArray(result)).toBe(true);
    expect(result).not.toBeInstanceOf(Promise);
  });

  test.each<[string, FixtureOptions, string[]]>([
    ["git, no config, package.json with workspaces", {}, ["sis init"]],
    ["git, no config, package.json without workspaces", { manifest: "single" }, ["sis init --single"]],
    ["git, no config, no package.json", { manifest: "none" }, ["sis init"]],
    ["no git, no config, workspaces", { git: "none" }, ["git init", "sis init"]],
    [
      "git, config, no stones, empty baseline, no workflows",
      { config: "empty-baseline" },
      ["sis init", "sis init --ci all --dry-run"],
    ],
    [
      "git, config, baseline, no stones, workflows at the running version",
      {
        config: "baseline",
        workflows: {
          ".github/workflows/sis-create-stone.yml": pinned(RUNNING_VERSION),
          ".github/workflows/sis-release.yml": pinned(RUNNING_VERSION),
        },
      },
      ["sis version", "sis version --from-commits --dry-run"],
    ],
    [
      "git, config, two stones, both GitHub workflows pinned to another version",
      {
        config: "baseline",
        stones: 2,
        workflows: {
          ".github/workflows/sis-create-stone.yml": pinned(OTHER_VERSION),
          ".github/workflows/sis-release.yml": pinned(OTHER_VERSION),
        },
      },
      ["sis check", "sis roll --dry-run", "sis init --ci all --yes"],
    ],
    [
      "git, config, baseline, no stones, only sis-release.yml pinned to another version",
      { config: "baseline", workflows: { ".github/workflows/sis-release.yml": pinned(OTHER_VERSION) } },
      ["sis version", "sis version --from-commits --dry-run", "sis init --ci release --yes"],
    ],
    [
      "git, config, baseline, no stones, sis-create-stone.yml current and sis-release.yml pinned to another version",
      {
        config: "baseline",
        workflows: {
          ".github/workflows/sis-create-stone.yml": pinned(RUNNING_VERSION),
          ".github/workflows/sis-release.yml": pinned(OTHER_VERSION),
        },
      },
      ["sis version", "sis version --from-commits --dry-run", "sis init --ci all --yes"],
    ],
    [
      "git, config, two stones, gitlab file with only handle-merge and handle-push pinned to another version",
      {
        config: "baseline",
        stones: 2,
        workflows: {
          ".gitlab-ci-sisyphus.yml": `handle-merge:\n  script:\n    - bun add --global @r5n/sisyphus@${OTHER_VERSION}\nhandle-push:\n  script:\n    - sis roll --pr\n`,
        },
      },
      ["sis check", "sis roll --dry-run", "sis init --ci create-stone --yes"],
    ],
    [
      ".git file without gitdir, config, two stones, no workflows",
      { config: "baseline", git: "plain-file", ledger: true, stones: 2 },
      ["sis check", "sis roll --dry-run", "sis init --ci all --dry-run"],
    ],
    [
      "git, config, two stones, active ledger",
      { config: "baseline", ledger: true, stones: 2 },
      ["sis roll --resume", "sis roll --abort", "sis check"],
    ],
    [
      "linked worktree, ledger under its gitdir, config, two stones",
      { config: "baseline", git: "gitdir-file", ledger: true, stones: 2 },
      ["sis roll --resume", "sis roll --abort", "sis check"],
    ],
    [
      "git, malformed config, active ledger",
      { config: "malformed", ledger: true },
      ["sis check", "sis roll --resume", "sis roll --abort"],
    ],
  ])("%s", (_name, options, expected) => {
    expect(commands(createFixture(options))).toEqual(expected);
  });

  test("a subdirectory of a configured root suggests cd to that root, never sis init", () => {
    const root = createFixture({ config: "baseline", stones: 2 });
    const nested = join(root, "packages/foo/src");
    mkdirSync(nested, { recursive: true });

    expect(commands(nested)).toEqual(["cd ../../.."]);
  });

  test("the root walk stops at the repository root", () => {
    const outer = createFixture({ config: "baseline", git: "none" });
    const inner = join(outer, "nested-repository");
    mkdirSync(inner);
    initRepository(inner);

    expect(commands(inner)).toEqual(["sis init"]);
  });

  test("a workflow that mentions sis counts as installed CI", () => {
    const root = createFixture({
      config: "baseline",
      workflows: { ".github/workflows/release.yml": "jobs:\n  release:\n    steps:\n      - run: sis roll --yes\n" },
    });

    expect(commands(root)).toEqual(["sis version", "sis version --from-commits --dry-run"]);
  });

  test("a gitlab include with both jobs pinned elsewhere suggests the full selection", () => {
    const root = createFixture({
      config: "baseline",
      workflows: {
        ".gitlab-ci-sisyphus.yml": `handle-merge:\n  script: [x]\nrelease:\n  script:\n    - bun add --global @r5n/sisyphus@${OTHER_VERSION}\n`,
      },
    });

    expect(commands(root)).toContain("sis init --ci all --yes");
  });

  test("a stone file whose name is not a stone id drops the stone and baseline rows only", () => {
    const root = createFixture({ config: "baseline", stones: 1 });
    write(join(root, ".sisyphus/stones/not a stone.json"), "{}");

    expect(commands(root)).toEqual(["sis init --ci all --dry-run"]);
  });

  test("an unreadable stones directory drops the stone rows and keeps the CI row", () => {
    const root = createFixture({ config: "baseline" });
    write(join(root, ".sisyphus/stones"), "a file where the directory should be");

    expect(commands(root)).toEqual(["sis init --ci all --dry-run"]);
  });

  test("a workflow directory entry that cannot be read drops only the CI rows", () => {
    const root = createFixture({ config: "baseline", stones: 2 });
    mkdirSync(join(root, ".github/workflows/broken.yml"), { recursive: true });

    expect(commands(root)).toEqual(["sis check", "sis roll --dry-run"]);
  });

  test("GIT_DIR in the environment skips the repository and ledger rows", () => {
    const root = createFixture({ config: "baseline", git: "none", stones: 2 });
    const original = process.env.GIT_DIR;
    process.env.GIT_DIR = join(root, "elsewhere");
    try {
      expect(commands(root)).toEqual(["sis check", "sis roll --dry-run", "sis init --ci all --dry-run"]);
    } finally {
      if (original === undefined) delete process.env.GIT_DIR;
      else process.env.GIT_DIR = original;
    }
  });

  test("never returns more than three suggestions", () => {
    const root = createFixture({ config: "baseline", git: "none", ledger: false, stones: 2 });

    expect(suggest(root).length).toBeLessThanOrEqual(MAX_SUGGESTIONS);
    expect(commands(root)).toEqual(["git init", "sis check", "sis roll --dry-run"]);
  });
});

describe("suggestions in help", () => {
  function recordingGit(root: string): { calls: () => string; env: Record<string, string | undefined> } {
    const bin = join(root, "shim-bin");
    const log = join(root, "git-calls");
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), `#!/bin/sh\necho "$*" >> "${log}"\nexit 1\n`);
    chmodSync(join(bin, "git"), EXECUTABLE_MODE);
    return {
      calls: () => (existsSync(log) ? readFileSync(log, "utf8") : ""),
      env: isolatedGitEnv({ PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}` }),
    };
  }

  test("bare sis, --help and --help --json show the same suggestions without running git", async () => {
    const root = createFixture({ config: "baseline", stones: 2 });
    const git = recordingGit(root);

    const bare = await runSis([], { cwd: root, env: git.env });
    const help = await runSis(["--help"], { cwd: root, env: git.env });
    const json = await runSis(["--help", "--json"], { cwd: root, env: git.env });

    for (const result of [bare, help, json]) expect(result.exitCode).toBe(0);
    expect(help.stdout).toContain("sis check");
    expect(help.stdout).toContain("sis roll --dry-run");
    expect(bare.stdout).toContain("sis roll --dry-run");
    expect(JSON.parse(json.stdout).suggestions.map((entry: { command: string }) => entry.command)).toEqual([
      "sis check",
      "sis roll --dry-run",
      "sis init --ci all --dry-run",
    ]);
    expect(git.calls()).toBe("");
  });

  test("the same state gives byte-identical help", async () => {
    const root = createFixture({ config: "baseline", ledger: true, stones: 2 });

    const first = await runSis(["--help", "--json"], { cwd: root, env: isolatedGitEnv() });
    const second = await runSis(["--help", "--json"], { cwd: root, env: isolatedGitEnv() });

    expect(first.stdout).toBe(second.stdout);
    expect(first.stdout).toContain("sis roll --resume");
  });

  test("a scratch repository with a monorepo package.json gets exactly one suggestion", async () => {
    const root = createFixture();

    const result = await runSis(["--help", "--json"], { cwd: root, env: isolatedGitEnv() });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).suggestions).toEqual([
      { command: "sis init", reason: "Versioning is not set up here" },
    ]);
  });

  test("a malformed config still lets help exit 0 and suggests sis check", async () => {
    const root = createFixture({ config: "malformed" });

    const result = await runSis(["--help", "--json"], { cwd: root, env: isolatedGitEnv() });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).suggestions[0]).toMatchObject({ command: "sis check" });
  });

  test("an outdated pin names the running version", async () => {
    const root = createFixture({
      config: "baseline",
      workflows: { ".github/workflows/sis-release.yml": pinned(OTHER_VERSION) },
    });

    const result = await runSis(["--help", "--json"], { cwd: root, env: isolatedGitEnv() });

    const outdated = JSON.parse(result.stdout).suggestions.at(-1);
    expect(outdated).toEqual({
      command: "sis init --ci release --yes",
      reason: `The workflows pin @r5n/sisyphus@${OTHER_VERSION}; this is ${packageVersion}`,
    });
  });
});
