import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { installationPath, prepareInstallation } from "../helpers/installation";
import { type Answer, CANCEL, INITIAL, inTerminal, type Shown, type TerminalSession } from "../helpers/terminal";

const FULL_SETUP: Record<string, Answer> = {
  "Default methodology pack for new tasks": "tdd",
  "Model for claude on tasks": "",
  "Model for codex on reviews": "gpt-5.5",
  "Run tasks and reviews on different agents or models?": true,
  "Set up ari in this repository?": true,
  "What should ari install?": INITIAL,
  "Where should MCP servers and skills go?": "project",
  "Which agent implements tasks?": "claude",
  "Which agent reviews changes?": "codex",
  "Which agents do you use in this repository?": INITIAL,
  "Write these changes?": true,
};

const repo = perTestRepo(() => createRepo({ initialise: false }));

beforeEach(async () => {
  await prepareInstallation(repo);
});

function session(script: Record<string, Answer>, flags: readonly string[] = []): Promise<TerminalSession> {
  return inTerminal(repo, ["install", ...flags], script, { PATH: installationPath(repo) });
}

function messages(shown: readonly Shown[]): string[] {
  return shown.map((prompt) => prompt.message);
}

describe("ari install in a terminal", () => {
  test("asks each step in order, pre-selects what was found and writes the chosen setup", async () => {
    const result = await session(FULL_SETUP);

    expect(result.exitCode).toBe(0);
    expect(messages(result.shown)).toEqual([
      "Set up ari in this repository?",
      "Default methodology pack for new tasks",
      "Which agents do you use in this repository?",
      "Where should MCP servers and skills go?",
      "What should ari install?",
      "Run tasks and reviews on different agents or models?",
      "Which agent implements tasks?",
      "Model for claude on tasks",
      "Which agent reviews changes?",
      "Model for codex on reviews",
      "Write these changes?",
    ]);
    const [, , agents, , targets] = result.shown;
    expect(agents?.initial).toEqual(["claude", "codex"]);
    expect(targets?.initial).toEqual([
      "hooks:claude",
      "hooks:codex",
      "mcp:claude",
      "mcp:codex",
      "skill:claude",
      "skill:codex",
      "git",
    ]);
    const config = JSON.parse(repo.read(".ari/config.json"));
    expect(config.pack).toBe("tdd");
    expect(config.review).toMatchObject({ agent: "codex", model: "gpt-5.5" });
    expect(existsSync(join(repo.root, ".agents/skills/ariadne/SKILL.md"))).toBe(true);
    expect(existsSync(join(repo.root, ".agents/skills/ariadne-design/SKILL.md"))).toBe(true);
    expect(existsSync(join(repo.root, ".claude/skills/ariadne-setup/SKILL.md"))).toBe(true);
    expect(existsSync(join(repo.root, ".agents/skills/ariadne-setup"))).toBe(false);
    const plain = Bun.stripANSI(result.stdout);
    expect(plain).toMatch(/\.claude\/skills\s+7 skills/);
    expect(plain).toMatch(/\.agents\/skills\s+6 skills/);
    expect(result.stdout).toContain("Self-check passed");
    expect(result.stdout).toContain("ari is ready");
  });

  test("a second run is a status screen: everything is current, so it asks nothing", async () => {
    await session(FULL_SETUP);
    const before = repo.read(".ari/config.json");
    const result = await session({});

    expect(result.exitCode).toBe(0);
    expect(result.shown).toEqual([]);
    expect(result.stdout).toContain("Everything is up to date");
    expect(repo.read(".ari/config.json")).toBe(before);
  });

  test("--check in a terminal asks nothing on an installed repository and exits 0", async () => {
    await session(FULL_SETUP);
    const result = await session({}, ["--check"]);

    expect(result.exitCode).toBe(0);
    expect(result.shown).toEqual([]);
    expect(result.stdout).toContain("Up to date: nothing would change and every check passed");
  });

  test("--check in a terminal asks the questions, never asks to write, and exits 1 while the plan is not current", async () => {
    const result = await session(FULL_SETUP, ["--check"]);

    expect(result.exitCode).toBe(1);
    expect(messages(result.shown)).not.toContain("Write these changes?");
    expect(result.stdout).toContain("install plan");
    expect(result.stdout).toContain("Not up to date, or a check failed");
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  test("cancelling at the final confirm writes nothing", async () => {
    const result = await session({ ...FULL_SETUP, "Write these changes?": CANCEL });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Cancelled, nothing changed");
    expect(await repo.git("status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(existsSync(join(repo.root, ".git/hooks/pre-commit"))).toBe(false);
  });

  test("choosing a skill another agent's copy covers asks before installing it twice", async () => {
    const result = await session({
      ...FULL_SETUP,
      "Leave out the Gemini CLI skill?": true,
      "Run tasks and reviews on different agents or models?": false,
      "What should ari install?": ["hooks:claude", "skill:codex", "skill:gemini"],
      "Which agents do you use in this repository?": ["claude", "codex", "gemini"],
    });

    expect(result.exitCode).toBe(0);
    expect(messages(result.shown)).toContain("Leave out the Gemini CLI skill?");
    expect(result.stdout).toContain("Gemini CLI was not found on PATH");
    expect(existsSync(join(repo.root, ".agents/skills/ariadne/SKILL.md"))).toBe(true);
    expect(existsSync(join(repo.root, ".gemini/skills/ariadne/SKILL.md"))).toBe(false);
  });

  test("a git hook manager is shown with its lines, and declining to continue writes nothing", async () => {
    repo.write("lefthook.yml", "pre-commit:\n  commands: {}\n");
    await repo.commitAll("lefthook");
    const result = await session({ ...FULL_SETUP, "Continue without git hooks?": false });

    expect(result.exitCode).toBe(0);
    expect(messages(result.shown)).toContain("Continue without git hooks?");
    expect(result.stdout).toContain("run: ari scope --staged");
    expect(result.stdout).toContain("Cancelled, nothing changed");
    expect(existsSync(join(repo.root, ".ari/config.json"))).toBe(false);
  });
});
