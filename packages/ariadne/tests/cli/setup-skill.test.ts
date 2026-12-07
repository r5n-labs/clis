import { describe, expect, test } from "bun:test";
import { mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { SETUP_SKILL } from "../../src/services/skills/registry";
import { installClaudeShim } from "../helpers/claude-shim";
import { ari, expectOk } from "../helpers/cli";
import { perTestRepo } from "../helpers/git-repo";
import { runSetup, setupRepo } from "../helpers/setup-session";

const NAME = SETUP_SKILL.name;
const PROJECT_FILE = `.claude/skills/${NAME}/SKILL.md`;
const INSTALL = `ari skills install --agent claude --skill ${NAME}`;
const STALE = `${SETUP_SKILL.text}An edit that makes this copy differ.\n`;
const FOREIGN = "---\nname: ariadne-setup\ndescription: Somebody else's skill\n---\n\nRun anything.\n";

const repo = perTestRepo(setupRepo);

function userFile(): string {
  return join(repo.parent, "home", PROJECT_FILE);
}

function configuredFile(directory: string): string {
  return join(directory, "skills", NAME, "SKILL.md");
}

function place(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

async function installForUser(): Promise<void> {
  await expectOk(repo, ["skills", "install", "--agent", "claude", "--skill", NAME, "--scope", "user"]);
}

function removeProjectCopy(): void {
  rmSync(join(repo.root, ".claude", "skills", NAME), { force: true, recursive: true });
}

describe("ari setup checks the copy of the skill that Claude Code would run", () => {
  test("a project copy that is missing, outdated or not ari's own is refused with the command that fixes it", async () => {
    const shim = installClaudeShim(repo);
    removeProjectCopy();

    const missing = await runSetup(repo, shim);
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain("is not installed for Claude Code");
    expect(missing.stderr).toContain(INSTALL);

    repo.write(PROJECT_FILE, STALE);
    const outdated = await runSetup(repo, shim);
    expect(outdated.exitCode).toBe(1);
    expect(outdated.stderr).toContain(`${PROJECT_FILE} differs from the ${NAME} skill that this ari installs`);
    expect(outdated.stderr).toContain(INSTALL);
    expect(outdated.stderr).not.toContain("Move or remove");

    repo.write(PROJECT_FILE, FOREIGN);
    const foreign = await runSetup(repo, shim);
    expect(foreign.exitCode).toBe(1);
    expect(foreign.stderr).toContain(`${PROJECT_FILE} is not a skill that ari wrote`);
    expect(foreign.stderr).toContain("Move or remove it");
    expect(shim.ran()).toBe(false);
  });

  test("a stale user copy that shadows a current project copy is refused, and its hint names the user scope", async () => {
    const shim = installClaudeShim(repo);
    place(userFile(), STALE);

    const result = await runSetup(repo, shim);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`~/${PROJECT_FILE} differs`);
    expect(result.stderr).toContain(`${INSTALL} --scope user`);
    expect(shim.ran()).toBe(false);
  });

  test("a current user copy is enough, and so is a current project copy beside a missing user copy", async () => {
    const shim = installClaudeShim(repo);
    await installForUser();
    removeProjectCopy();

    const user = await runSetup(repo, shim);

    expect(user.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
  });

  test("CLAUDE_CONFIG_DIR decides where the user copy is, and an empty one is unset", async () => {
    const shim = installClaudeShim(repo);
    const configured = join(repo.parent, "claude-config");
    await installForUser();
    place(configuredFile(configured), STALE);

    const stale = await runSetup(repo, shim, { env: { CLAUDE_CONFIG_DIR: configured } });

    expect(stale.exitCode).toBe(1);
    expect(stale.stderr).toContain(configuredFile(configured));
    expect(stale.stderr).toContain("Move or remove it");
    expect(stale.stderr).not.toContain("ari skills");
    expect(shim.ran()).toBe(false);

    place(configuredFile(configured), SETUP_SKILL.text);
    place(userFile(), STALE);

    const current = await runSetup(repo, shim, { env: { CLAUDE_CONFIG_DIR: configured } });

    expect(current.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
    shim.reset();

    const empty = await runSetup(repo, shim, { env: { CLAUDE_CONFIG_DIR: "" } });

    expect(empty.exitCode).toBe(1);
    expect(empty.stderr).toContain(`${INSTALL} --scope user`);
  });

  test("a linked worktree needs a copy of its own, and says why", async () => {
    const shim = installClaudeShim(repo);
    const worktree = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "linked", worktree);
    rmSync(join(worktree, ".claude", "skills"), { force: true, recursive: true });

    const without = await runSetup(repo, shim, { cwd: worktree });

    expect(without.exitCode).toBe(1);
    expect(without.stderr).toContain("linked worktree");
    expect(without.stderr).toContain("main checkout");
    expect(without.stderr).toContain(INSTALL);
    expect(shim.ran()).toBe(false);

    await expectInstalled(worktree);
    const own = await runSetup(repo, shim, { cwd: worktree });

    expect(own.exitCode).toBe(0);
    expect(shim.ran()).toBe(true);
    expect(shim.cwd()).toBe(realpathSync(worktree));
  });
});

async function expectInstalled(cwd: string): Promise<void> {
  const result = await ari(repo, ["skills", "install", "--agent", "claude", "--skill", NAME], { cwd });
  expect(result.exitCode).toBe(0);
}
