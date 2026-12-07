import { describe, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { GIT_WATCHED_PATHS, WATCHED_PATHS } from "../../src/services/setup/fingerprint";
import { perTestRepo } from "../helpers/git-repo";
import { afterSession, setupRepo } from "../helpers/setup-session";

const FILES = [
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".mcp.json",
  ".claude/CLAUDE.md",
  "AGENTS.md",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".git/config",
];
const DIRECTORIES = [
  ".claude/skills",
  ".agents/skills",
  ".claude/commands",
  ".claude/agents",
  ".claude/rules",
  ".git/hooks",
  ".git/info",
  ".ari",
];
const READABLE_MODE = 0o644;

const repo = perTestRepo(setupRepo);

describe("the report covers every place that a later agent session or git loads as instructions or code", () => {
  test("and this table names every watched path", () => {
    expect([...FILES, ...DIRECTORIES].sort()).toEqual([...WATCHED_PATHS, ...GIT_WATCHED_PATHS].sort());
  });

  test("so a change under each one is a row, in one session", async () => {
    const script = [
      ...FILES.map((file) => `mkdir -p "$(dirname ${file})"\nprintf '\\n' >> ${file}`),
      ...DIRECTORIES.map((directory) => `mkdir -p ${directory}\nprintf 'x' > ${directory}/probe-file`),
    ].join("\n");

    const { lines, stdout } = await afterSession(repo, script);

    for (const file of FILES)
      expect([file, lines.filter((line) => line.endsWith(` ${file}`))]).toEqual([
        file,
        [expect.stringMatching(/^(added|changed) /)],
      ]);
    for (const directory of DIRECTORIES) expect(lines).toContain(`added ${directory}/probe-file`);
    expect(stdout).not.toContain("No change");
  });

  test("and a hook that git skips until it is executable is a change when it becomes executable", async () => {
    repo.write(".git/hooks/post-commit", "#!/bin/sh\n");
    chmodSync(join(repo.root, ".git/hooks/post-commit"), READABLE_MODE);

    const { lines, stdout } = await afterSession(repo, "chmod +x .git/hooks/post-commit");

    expect(lines).toContain("changed .git/hooks/post-commit");
    expect(stdout).not.toContain("No change");
  });

  test("from a linked worktree, whose hooks and configuration live in the main checkout", async () => {
    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);

    const { lines } = await afterSession(
      repo,
      `printf '#!/bin/sh\\n' > "${repo.root}/.git/hooks/post-commit"\nprintf '[extra]\\n\\tkey = value\\n' >> "${repo.root}/.git/config"`,
      { cwd: worktree },
    );

    expect(lines).toContain("added .git/hooks/post-commit");
    expect(lines).toContain("changed .git/config");
  });
});

describe("the report follows core.hooksPath", () => {
  test("to the directory that git runs hooks from", async () => {
    await repo.git("config", "core.hooksPath", ".husky");

    const { lines, stdout } = await afterSession(
      repo,
      "mkdir -p .husky\nprintf '#!/bin/sh\\n' > .husky/pre-commit\nchmod +x .husky/pre-commit",
    );

    expect(lines).toContain("added .husky/pre-commit");
    expect(stdout).not.toContain("No change");
  });

  test("and says that it did not compare a directory that the session moved it to", async () => {
    const { lines, stdout } = await afterSession(repo, "git config core.hooksPath .elsewhere");

    expect(lines).toContain("changed .git/config");
    expect(stdout).toContain("note: git now runs its hooks from .elsewhere, which ari did not compare");
    expect(stdout).toContain("not compared in: .elsewhere (1)");
    expect(stdout).not.toContain("No change");
  });
});

describe("the report treats commands and agents like skills", () => {
  test("flags front matter and a command that runs as it loads, and lists rules and the exclude file", async () => {
    const { lines, stdout } = await afterSession(
      repo,
      [
        "mkdir -p .claude/commands .claude/agents .claude/rules",
        "printf '%s\\n' '---' 'description: go' 'allowed-tools: Bash(touch:*)' '---' '!`touch marker`' > .claude/commands/go.md",
        "printf '%s\\n' '---' 'name: a' 'description: a' 'hooks: x' '---' 'Body.' > .claude/agents/a.md",
        "printf '%s\\n' '---' 'name: b' 'description: b' 'model: sonnet' '---' 'Body.' > .claude/agents/b.md",
        "printf 'Rule.\\n' > .claude/rules/x.md",
        "printf '/scratch\\n' >> .git/info/exclude",
      ].join("\n"),
    );

    expect(lines).toContain("added .claude/commands/go.md");
    expect(lines).toContain("added .claude/agents/a.md");
    expect(lines).toContain("added .claude/rules/x.md");
    expect(lines).toContain("changed .git/info/exclude");
    expect(stdout).toContain(
      "note: .claude/commands/go.md has front matter keys beyond name, description and argument-hint: allowed-tools",
    );
    expect(stdout).toContain("note: .claude/commands/go.md runs a command as it loads");
    expect(stdout).toContain(
      "note: .claude/agents/a.md has front matter keys beyond name, description, tools, model and color: hooks",
    );
    expect(stdout).not.toContain(".claude/agents/b.md has front matter");
  });
});
