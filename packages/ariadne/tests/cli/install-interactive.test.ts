import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { CLI_ENTRY, cliEnv } from "../helpers/cli";
import { createRepo, type TestRepo } from "../helpers/git-repo";

type Shown = { kind: string; message: string; initial: unknown; options: unknown[] | null };
type Session = { exitCode: number; stdout: string; shown: Shown[] };
type Answer = string | boolean | readonly string[];

const PACKAGE_ROOT = resolve(import.meta.dir, "../..");
const PROMPTS_PATH = Bun.resolveSync("@clack/prompts", PACKAGE_ROOT);
const EXECUTABLE_MODE = 0o755;
const INITIAL = "<initial>";
const CANCEL = "<cancel>";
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

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo({ initialise: false });
  repo.write("README.md", "# fixture\n");
  await repo.commitAll("base");
  const agents = join(repo.parent, "agents");
  mkdirSync(agents);
  for (const [name, version] of [
    ["claude", "2.1.300 (Claude Code)"],
    ["codex", "codex-cli 0.98.0"],
  ] as const) {
    writeFileSync(join(agents, name), `#!/bin/sh\necho "${version}"\n`);
    chmodSync(join(agents, name), EXECUTABLE_MODE);
  }
  const tools = join(repo.parent, "tools");
  mkdirSync(tools);
  symlinkSync(Bun.which("git") ?? "/usr/bin/git", join(tools, "git"));
});

afterEach(() => {
  repo.dispose();
});

async function session(script: Record<string, Answer>, flags: readonly string[] = []): Promise<Session> {
  const shownFile = join(repo.parent, "shown.json");
  const source = `
    import { writeFileSync } from "node:fs";
    import { mock } from "bun:test";
    const original = { ...await import(${JSON.stringify(PROMPTS_PATH)}) };
    const script = ${JSON.stringify(script)};
    const shown = [];
    const answer = (kind) => async (params) => {
      shown.push({
        initial: params.initialValues ?? params.initialValue ?? null,
        kind,
        message: params.message,
        options: params.options ? params.options.map((option) => option.value) : null,
      });
      const value = script[params.message];
      if (value === undefined) throw new Error("Unscripted prompt: " + params.message);
      if (value === ${JSON.stringify(CANCEL)}) return original.CANCEL_SYMBOL;
      if (value === ${JSON.stringify(INITIAL)}) return params.initialValues ?? params.initialValue;
      return value;
    };
    mock.module(${JSON.stringify(PROMPTS_PATH)}, () => ({
      ...original,
      confirm: answer("confirm"),
      multiselect: answer("multiselect"),
      select: answer("select"),
      text: answer("text"),
    }));
    Object.defineProperty(process.stdin, "isTTY", { value: true });
    Object.defineProperty(process.stdout, "isTTY", { value: true });
    process.on("exit", () => writeFileSync(${JSON.stringify(shownFile)}, JSON.stringify(shown)));
    process.argv = [process.execPath, "ari", "install", ...${JSON.stringify(flags)}];
    await import(${JSON.stringify(CLI_ENTRY)});
  `;
  const env = cliEnv(repo);
  const path = [join(repo.parent, "bin"), join(repo.parent, "agents"), join(repo.parent, "tools"), "/usr/bin", "/bin"];
  const child = Bun.spawn([process.execPath, "--eval", source], {
    cwd: repo.root,
    env: { ...env, PATH: path.join(":") },
    stderr: "pipe",
    stdin: "pipe",
    stdout: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (!existsSync(shownFile)) throw new Error(`ari install exited ${exitCode} early: ${stderr}`);
  const shown = JSON.parse(readFileSync(shownFile, "utf8")) as Shown[];
  if (stderr.includes("Unscripted prompt")) throw new Error(stderr);
  return { exitCode, shown, stdout };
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
    expect(result.stdout).toContain("6 skills");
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
