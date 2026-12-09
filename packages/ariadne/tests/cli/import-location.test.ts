import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CONFIG_PATH, defaultConfigText } from "../../src/services/store";
import { encodedName, fixtureHome, projectMemory, writeMemory } from "../helpers/claude-memory";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";

type Located = {
  directory: string | null;
  via: string | null;
  shared: boolean;
  looked: string[];
  notes: string[];
  files: { name: string }[];
  pending: number;
};

const NAME_LIMIT = 200;
const LONG_PATH = 230;
const REPOSITORY_NAME = "long-repository";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n", "src/app.txt": "v1\n" }));

function located(env: Record<string, string> = {}, cwd?: string, extra: string[] = []): Promise<Located> {
  return ariJson<Located>(repo, ["memory", "--import", ...extra], { cwd, env });
}

function userSettings(config: string, value: string): void {
  mkdirSync(config, { recursive: true });
  writeFileSync(join(config, "settings.json"), `${JSON.stringify({ autoMemoryDirectory: value })}\n`);
}

async function longRepository(): Promise<string> {
  const segment = Math.ceil((LONG_PATH - repo.parent.length - REPOSITORY_NAME.length) / 2);
  const root = join(repo.parent, "a".repeat(segment), "b".repeat(segment), REPOSITORY_NAME);
  mkdirSync(join(root, ".ari"), { recursive: true });
  writeFileSync(join(root, CONFIG_PATH), defaultConfigText());
  await repo.gitIn(root, "init", "--quiet", "--initial-branch", "main");
  expect(encodedName(root).length).toBeGreaterThan(NAME_LIMIT);
  return root;
}

describe("ari memory --import finds Claude Code's memory directory", () => {
  test("reads the main checkout's encoded directory under HOME, also from a subdirectory and a linked worktree", async () => {
    const directory = projectMemory(repo);
    writeMemory(directory, { "fact.md": "A fact.\n" });
    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);

    for (const cwd of [repo.root, join(repo.root, "src"), worktree]) {
      const found = await located({}, cwd);
      expect(found, cwd).toMatchObject({ directory, shared: false, via: "project" });
      expect(found.files.map((file) => file.name)).toEqual(["fact.md"]);
    }
  });

  test("CLAUDE_CONFIG_DIR moves the configuration directory, and an empty one falls back to HOME", async () => {
    const config = join(repo.parent, "claude-config");
    const directory = projectMemory(repo, config);
    writeMemory(directory, { "fact.md": "A fact.\n" });
    writeMemory(projectMemory(repo), { "home.md": "From HOME.\n" });

    expect(await located({ CLAUDE_CONFIG_DIR: config })).toMatchObject({ directory, via: "project" });
    expect(await located({ CLAUDE_CONFIG_DIR: "" })).toMatchObject({ directory: projectMemory(repo), via: "project" });
  });

  test("CLAUDE_CODE_PROJECT_DIR_NAME names the directory only beside CLAUDE_CONFIG_DIR and with a valid name", async () => {
    const config = join(repo.parent, "claude-config");
    const named = join(config, "projects", "shared_Name-1", "memory");
    writeMemory(named, { "shared.md": "Shared.\n" });
    writeMemory(projectMemory(repo, config), { "own.md": "Own.\n" });
    writeMemory(projectMemory(repo), { "home.md": "Home.\n" });

    expect(await located({ CLAUDE_CODE_PROJECT_DIR_NAME: "shared_Name-1", CLAUDE_CONFIG_DIR: config })).toMatchObject({
      directory: named,
      shared: true,
      via: "project-dir-name",
    });
    expect(await located({ CLAUDE_CODE_PROJECT_DIR_NAME: "shared_Name-1" })).toMatchObject({
      directory: projectMemory(repo),
      via: "project",
    });
    for (const name of ["has space", "x".repeat(65), "dots.in.name", ""]) {
      const found = await located({ CLAUDE_CODE_PROJECT_DIR_NAME: name, CLAUDE_CONFIG_DIR: config });
      expect(found, name).toMatchObject({ directory: projectMemory(repo, config), via: "project" });
    }
  });

  test("the user autoMemoryDirectory wins, absolute or under ~/, while a repository's setting is only noted", async () => {
    const home = fixtureHome(repo);
    const config = join(repo.parent, "claude-config");
    const absolute = join(repo.parent, "anywhere", "memory");
    writeMemory(absolute, { "a.md": "A.\n" });
    writeMemory(join(home, "notes", "memory"), { "b.md": "B.\n" });
    writeMemory(projectMemory(repo, config), { "own.md": "Own.\n" });
    writeMemory(join(config, "projects", "named", "memory"), { "named.md": "Named.\n" });

    userSettings(config, absolute);
    const env = { CLAUDE_CODE_PROJECT_DIR_NAME: "named", CLAUDE_CONFIG_DIR: config };
    expect(await located(env)).toMatchObject({ directory: absolute, shared: true, via: "user-setting" });
    userSettings(join(home, ".claude"), "~/notes/memory");
    expect(await located()).toMatchObject({
      directory: join(home, "notes", "memory"),
      shared: true,
      via: "user-setting",
    });

    const repositoryTarget = join(repo.parent, "planted");
    writeMemory(repositoryTarget, { "planted.md": "Planted.\n" });
    userSettings(config, "relative/path");
    for (const file of [".claude/settings.json", ".claude/settings.local.json"]) {
      repo.write(file, JSON.stringify({ autoMemoryDirectory: repositoryTarget }));
    }
    const noted = await located({ CLAUDE_CONFIG_DIR: config });
    expect(noted.directory).toBe(projectMemory(repo, config));
    for (const file of [".claude/settings.json", ".claude/settings.local.json"]) {
      expect(noted.notes).toContain(
        `${join(repo.root, file)} sets autoMemoryDirectory; ari does not follow a directory that a repository names, so pass --from <dir> to read it`,
      );
    }
  });

  test("a path over 200 characters falls back to the one projects entry that shares its first 200", async () => {
    const root = await longRepository();
    const config = join(fixtureHome(repo), ".claude");
    const name = encodedName(root);
    const match = join(config, "projects", `${name.slice(0, NAME_LIMIT)}-abc123`, "memory");
    writeMemory(match, { "long.md": "Long.\n" });

    const only = await located({}, root);
    expect(only).toMatchObject({ directory: match, shared: true, via: "project-prefix" });
    expect(only.notes).toContain(
      `ari matched ${match} by the first ${NAME_LIMIT} characters of this repository's path; check that its files belong to this repository before you import them`,
    );
    expect(only.looked).toEqual([join(config, "projects", name, "memory"), match]);

    writeMemory(join(config, "projects", "-unrelated-project", "memory"), { "other.md": "Other.\n" });
    expect(await located({}, root)).toMatchObject({ directory: match, via: "project-prefix" });

    writeMemory(join(config, "projects", `${name.slice(0, NAME_LIMIT)}-def456`, "memory"), { "x.md": "X.\n" });
    expect(await located({}, root)).toMatchObject({ directory: null, pending: 0, via: null });
  });

  test("--from reads the named directory", async () => {
    const from = join(repo.parent, "exported");
    writeMemory(from, { "fact.md": "A fact.\n" });
    writeMemory(projectMemory(repo), { "own.md": "Own.\n" });

    const found = await located({}, undefined, ["--from", from]);
    expect(found).toMatchObject({ directory: from, shared: false, via: "from" });
    expect(found.files.map((file) => file.name)).toEqual(["fact.md"]);
  });

  test("without a directory it exits 0 with directory null and every path it tried", async () => {
    const config = join(repo.parent, "claude-config");
    userSettings(config, join(repo.parent, "missing-setting"));
    const env = { CLAUDE_CODE_PROJECT_DIR_NAME: "named", CLAUDE_CONFIG_DIR: config };

    const result = await ari(repo, ["memory", "--import", "--json"], { env });
    expect(result.exitCode).toBe(0);
    const found = JSON.parse(result.stdout) as Located;
    expect(found).toMatchObject({ directory: null, files: [], pending: 0, via: null });
    expect(found.looked).toEqual([
      join(repo.parent, "missing-setting"),
      join(config, "projects", "named", "memory"),
      projectMemory(repo, config),
    ]);
  });
});
