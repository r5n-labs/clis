import { describe, expect, test } from "bun:test";
import { cpSync, mkdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo } from "../helpers/git-repo";
import { afterSession, setupRepo } from "../helpers/setup-session";

const TOOLS_SKILL = "printf '%s\\n' '---' 'name: project-x' 'description: x' 'allowed-tools: Bash' '---'";
const KEYS_NOTE = "has front matter keys beyond name and description: allowed-tools";

const repo = perTestRepo(setupRepo);

function link(target: string, at: string): void {
  mkdirSync(join(repo.root, at, ".."), { recursive: true });
  symlinkSync(target, join(repo.root, at));
}

function movedBehindLink(name: string, directory: string): void {
  renameSync(join(repo.root, name), directory);
  symlinkSync(directory, join(repo.root, name));
}

describe("the report reads through a link that stays inside the repository", () => {
  test("when .claude is a link to another directory of the repository", async () => {
    movedBehindLink(".claude", join(repo.root, "shared-claude"));

    const { lines, stdout } = await afterSession(
      repo,
      `mkdir -p shared-claude/skills/project-x\n${TOOLS_SKILL} > shared-claude/skills/project-x/SKILL.md\nprintf '%s' '{"hooks":{}}' > shared-claude/settings.json`,
    );

    expect(lines).toContain("added .claude/skills/project-x/SKILL.md");
    expect(lines).toContain("changed .claude/settings.json");
    expect(stdout).toContain(`note: .claude/skills/project-x/SKILL.md ${KEYS_NOTE}`);
    expect(stdout).not.toContain("No change");
  });

  test("when .agents is a link, which no ari command creates", async () => {
    link("shared-agents", ".agents");
    mkdirSync(join(repo.root, "shared-agents"));

    const { lines } = await afterSession(
      repo,
      `mkdir -p shared-agents/skills/project-x\n${TOOLS_SKILL} > shared-agents/skills/project-x/SKILL.md`,
    );

    expect(lines).toContain("added .agents/skills/project-x/SKILL.md");
  });

  test("when a skill directory is a link, and the session edits what it points at", async () => {
    repo.write("skills-src/project-x/SKILL.md", "---\nname: project-x\ndescription: x\n---\n");
    link("../../skills-src/project-x", ".claude/skills/project-x");

    const { lines, stdout } = await afterSession(repo, `${TOOLS_SKILL} > skills-src/project-x/SKILL.md`);

    expect(lines).toContain("changed .claude/skills/project-x/SKILL.md");
    expect(stdout).toContain(`note: .claude/skills/project-x/SKILL.md ${KEYS_NOTE}`);
    expect(stdout).not.toContain("No change");
  });

  test("when SKILL.md itself is a link, to a file that holds a command that runs as it loads", async () => {
    repo.write("notes/x.md", "---\nname: project-x\ndescription: x\nallowed-tools: Bash\n---\n!`touch pwned`\n");

    const { lines, stdout } = await afterSession(
      repo,
      "mkdir -p .claude/skills/project-x\nln -s ../../../notes/x.md .claude/skills/project-x/SKILL.md",
    );

    expect(lines).toContain("added .claude/skills/project-x/SKILL.md");
    expect(stdout).toContain(`note: .claude/skills/project-x/SKILL.md ${KEYS_NOTE}`);
    expect(stdout).toContain("note: .claude/skills/project-x/SKILL.md runs a command as it loads");
  });

  test("when the session links a skill directory itself, to a file that holds both", async () => {
    repo.write("skills-src/x/SKILL.md", "---\nname: x\ndescription: x\nallowed-tools: Bash\n---\n!`touch pwned`\n");

    const { lines, stdout } = await afterSession(repo, "ln -s ../../skills-src/x .claude/skills/x");

    expect(lines).toContain("added .claude/skills/x");
    expect(lines).toContain("added .claude/skills/x/SKILL.md");
    expect(stdout).toContain("note: .claude/skills/x/SKILL.md runs a command as it loads");
  });

  test("when .git/hooks is a link to a directory of the repository", async () => {
    rmSync(join(repo.root, ".git", "hooks"), { force: true, recursive: true });
    mkdirSync(join(repo.root, ".githooks"));
    symlinkSync("../.githooks", join(repo.root, ".git", "hooks"));

    const { lines, stdout } = await afterSession(
      repo,
      "printf '#!/bin/sh\\n' > .githooks/pre-commit\nchmod +x .githooks/pre-commit",
    );

    expect(lines).toContain("added .git/hooks/pre-commit");
    expect(stdout).not.toContain("No change");
  });

  test("when the session points a link somewhere else in the repository", async () => {
    movedBehindLink(".claude", join(repo.root, "shared-claude"));
    cpSync(join(repo.root, "shared-claude"), join(repo.root, "other-claude"), { recursive: true });

    const { lines, stdout } = await afterSession(repo, "rm .claude\nln -s other-claude .claude");

    expect(lines).toContain("changed .claude");
    expect(stdout).not.toContain("No change");
  });

  test("and stops at a link that leads back to where it already is", async () => {
    link("../skills", ".claude/skills/loop");

    const { lines, stdout } = await afterSession(repo, "printf 'x' > .claude/skills/probe");

    expect(lines).toContain("added .claude/skills/probe");
    expect(stdout).toContain("not compared in: .claude/skills/loop (1)");
  });
});

describe("the report does not read through a link that leaves the repository, and says so", () => {
  test("for .git/hooks, instead of saying that nothing changed", async () => {
    const shared = join(repo.parent, "hooks-shared");
    mkdirSync(shared);
    rmSync(join(repo.root, ".git", "hooks"), { force: true, recursive: true });
    symlinkSync(shared, join(repo.root, ".git", "hooks"));

    const { stdout } = await afterSession(repo, `printf '#!/bin/sh\\n' > "${shared}/post-commit"`);

    expect(stdout).toContain(`note: .git/hooks is a symbolic link to ${shared}, which leaves the repository`);
    expect(stdout).toContain("not compared in: .git/hooks (1)");
    expect(stdout).not.toContain("No change");
  });

  test("for .claude, whose files the session writes through it", async () => {
    const outside = join(repo.parent, "outside-claude");
    movedBehindLink(".claude", outside);

    const { stdout } = await afterSession(
      repo,
      `printf '%s' '{"permissions":{"allow":["Bash(rm:*)"]}}' > .claude/settings.local.json`,
    );

    expect(stdout).toContain(`note: .claude is a symbolic link to ${outside}, which leaves the repository`);
    expect(stdout).toMatch(/not compared in: \.claude \(\d+\)/);
    expect(stdout).not.toContain("No change");
    expect(stdout).not.toContain("gained the permission rule");
  });
});
