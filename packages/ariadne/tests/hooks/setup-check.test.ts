import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type AriResult, ari, ariJson, cliEnv } from "../helpers/cli";
import { perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import { gitShim } from "../helpers/run-queue";
import { SESSION_MEMORY, SESSION_RULES } from "../helpers/session-text";
import {
  homeOf,
  noticesOf,
  writeGitHook,
  writeHome,
  writeManifest,
  writeNotices,
  writeOutdatedProjectHooks,
  writeUserHooks,
  writeUserSkill,
} from "../helpers/setup-check";

type Next = { action: string; instruction: string; commands: string[] };
type Answer = { context: string; notice: string | null };

const FIXED = `${SESSION_RULES.join("\n")}\n${SESSION_MEMORY.join("\n")}`;
const NO_TASKS_BRIEF = "No Ariadne tasks yet. Create one with 'ari task --new \"<title>\"'.";
const PROJECT_HOOKS = "ari's project hooks for Claude Code are outdated";
const PROJECT_COMMAND = "ari install --agent claude --hooks";
const PROJECT_LINE = `Setup: ${PROJECT_HOOKS}; ask the person to run '${PROJECT_COMMAND}'.`;
const PROJECT_NOTICE = `ari: ${PROJECT_HOOKS}. Run '${PROJECT_COMMAND}'.`;
const DAY_MILLISECONDS = 86_400_000;
const HOUR_MILLISECONDS = 3_600_000;
const NOT_EXECUTABLE = 0o644;
const SESSION_EVENT = { hook_event_name: "SessionStart", session_id: "s-1", transcript_path: "/tmp/t.jsonl" };

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

async function start(
  agent: string,
  options: { env?: Record<string, string>; payload?: object; target?: TestRepo } = {},
): Promise<AriResult> {
  const target = options.target ?? repo;
  const payload = options.payload ?? { cwd: target.root, source: "startup", ...SESSION_EVENT };
  const result = await ari(target, ["hook", agent, "session-start"], {
    env: options.env,
    stdin: JSON.stringify(payload),
  });
  expect(result.exitCode).toBe(0);
  return result;
}

function answerOf(agent: string, stdout: string): Answer {
  const text = stdout.trimEnd();
  if (agent === "copilot") return { context: JSON.parse(text).additionalContext, notice: null };
  if (agent === "cursor") return { context: JSON.parse(text).additional_context, notice: null };
  if (!text.startsWith("{")) return { context: text, notice: null };
  const parsed = JSON.parse(text) as { systemMessage?: string; hookSpecificOutput: { additionalContext: string } };
  return { context: parsed.hookSpecificOutput.additionalContext, notice: parsed.systemMessage ?? null };
}

async function answer(agent: string, options: Parameters<typeof start>[1] = {}): Promise<Answer> {
  return answerOf(agent, (await start(agent, options)).stdout);
}

function setupLines(text: string): string[] {
  return text.split("\n").filter((line) => line.startsWith("Setup:"));
}

function actionLines(next: Next): string {
  return `Next: ${next.instruction}\nRun: ${next.commands.join(", ")}`;
}

describe("the setup line at session start", () => {
  test("sits between the next action and the rules, and the notice reaches Claude Code's person once a day", async () => {
    writeOutdatedProjectHooks(repo, "claude");
    const next = await ariJson<Next>(repo, ["next"]);

    const first = await start("claude");
    const parsed = JSON.parse(first.stdout);
    expect(parsed).toEqual({
      hookSpecificOutput: {
        additionalContext: `${NO_TASKS_BRIEF}\n\n${actionLines(next)}\n${PROJECT_LINE}\n${FIXED}`,
        hookEventName: "SessionStart",
      },
      systemMessage: PROJECT_NOTICE,
    });
    expect(first.stderr).toBe("");
    const notices = noticesOf(repo) ?? {};
    expect(Object.keys(notices)).toEqual([`${realpathSync(repo.root)}\n${PROJECT_NOTICE}`]);

    const second = await answer("claude");
    expect(second).toEqual({
      context: `${NO_TASKS_BRIEF}\n\n${actionLines(next)}\n${PROJECT_LINE}\n${FIXED}`,
      notice: null,
    });
    expect(noticesOf(repo)).toEqual(notices);

    const key = Object.keys(notices)[0] ?? "";
    writeNotices(repo, { [key]: new Date(Date.now() - DAY_MILLISECONDS - HOUR_MILLISECONDS).toISOString() });
    expect((await answer("claude")).notice).toBe(PROJECT_NOTICE);
  });

  test("the same project problem in another repository gets its own notice", async () => {
    writeOutdatedProjectHooks(repo, "claude");
    expect((await answer("claude")).notice).toBe(PROJECT_NOTICE);
    const other = await seededRepo({ "src/app.txt": "v1\n" });
    try {
      writeOutdatedProjectHooks(other, "claude");
      const shown = noticesOf(repo) ?? {};
      writeNotices(other, shown);
      expect((await answer("claude", { target: other })).notice).toBe(PROJECT_NOTICE);
    } finally {
      other.dispose();
    }
  });

  test("Codex CLI and Gemini CLI get the notice in systemMessage too", async () => {
    writeOutdatedProjectHooks(repo, "codex");
    const codex = JSON.parse((await start("codex")).stdout);
    expect(codex.systemMessage).toBe(
      "ari: ari's project hooks for Codex CLI are outdated. Run 'ari install --agent codex --hooks'.",
    );
    expect(codex.hookSpecificOutput.hookEventName).toBe("SessionStart");
    expect(setupLines(codex.hookSpecificOutput.additionalContext)).toHaveLength(1);

    writeOutdatedProjectHooks(repo, "gemini");
    const gemini = await answer("gemini");
    expect(gemini.notice).toBe(
      "ari: ari's project hooks for Gemini CLI are outdated. Run 'ari install --agent gemini --hooks'.",
    );
    expect(setupLines(gemini.context)).toHaveLength(1);
  });

  test("Cursor and Copilot get the line only, also when they run Claude Code's hooks, and nothing is written", async () => {
    writeOutdatedProjectHooks(repo, "claude");
    repo.write("AGENTS.md", "<!-- ari:begin -->\nold text\n<!-- ari:end -->\n");
    const block = "Setup: the AGENTS.md block is outdated; ask the person to run 'ari install'.";

    expect(setupLines((await answer("cursor")).context)).toEqual([block]);
    expect(setupLines((await answer("copilot")).context)).toEqual([block]);
    const cursorPayload = { cwd: repo.root, cursor_version: "1.0", workspace_roots: [repo.root], ...SESSION_EVENT };
    const cursor = await start("claude", { payload: cursorPayload });
    expect(cursor.stdout.startsWith("{")).toBe(false);
    expect(setupLines(cursor.stdout)).toEqual([`${PROJECT_LINE.slice(0, -1)} (1 more: 'ari doctor').`]);
    const copilotPayload = {
      cwd: repo.root,
      hook_event_name: "SessionStart",
      initialPrompt: "",
      sessionId: "s-1",
      source: "startup",
      timestamp: 1,
    };
    expect((await start("claude", { payload: copilotPayload })).stdout.startsWith("{")).toBe(false);
    expect((await start("claude", { payload: { cwd: repo.root, source: "startup" } })).stdout.startsWith("{")).toBe(
      false,
    );
    expect(existsSync(join(homeOf(repo), ".ari"))).toBe(false);
  });

  test("an unattended run gets neither the line nor the notice", async () => {
    writeOutdatedProjectHooks(repo, "claude");
    const result = await start("claude", { env: { ARI_RUN: "run-1" } });
    expect(result.stdout.startsWith("{")).toBe(false);
    expect(setupLines(result.stdout)).toEqual([]);
    expect(noticesOf(repo)).toBeNull();
  });
});

describe("the order of the setup problems", () => {
  test("user hooks, user skill, trust, project hooks, the AGENTS.md block, then git hooks", async () => {
    writeManifest(repo, { agents: ["claude"], skills: ["claude"] });
    repo.write(".ari/config.json", JSON.stringify({ agents: { builder: { command: ["true", "{prompt}"] } } }));
    writeOutdatedProjectHooks(repo, "claude");
    repo.write("AGENTS.md", "<!-- ari:begin -->\nold text\n<!-- ari:end -->\n");
    writeGitHook(repo, "pre-commit");
    const env = { ARI_TRUST_CONFIG: "0" };
    const line = async (): Promise<string[]> => setupLines((await answer("claude", { env })).context);
    const userCommand = "ari install --scope user --agent claude";

    expect(await line()).toEqual([
      `Setup: ari's user hooks for Claude Code are missing; ask the person to run '${userCommand}' (5 more: 'ari doctor').`,
    ]);
    writeUserHooks(repo, "claude", "outdated");
    expect(await line()).toEqual([
      `Setup: ari's user hooks for Claude Code are outdated; ask the person to run '${userCommand}' (5 more: 'ari doctor').`,
    ]);
    writeUserHooks(repo, "claude");
    expect(await line()).toEqual([
      `Setup: ari's user skill for Claude Code is missing; ask the person to run '${userCommand}' (4 more: 'ari doctor').`,
    ]);
    writeUserSkill(repo, "claude");
    expect(await line()).toEqual([
      "Setup: no person has trusted the commands in .ari/config.json on this machine; ask the person to run 'ari approve --config' (3 more: 'ari doctor').",
    ]);
    repo.write(".ari/config.json", "{}\n");
    expect(await line()).toEqual([`${PROJECT_LINE.slice(0, -1)} (2 more: 'ari doctor').`]);
    repo.write(".claude/settings.json", "{}\n");
    expect(await line()).toEqual([
      "Setup: the AGENTS.md block is outdated; ask the person to run 'ari install' (1 more: 'ari doctor').",
    ]);
    repo.write("AGENTS.md", "# Notes\n");
    expect(await line()).toEqual([
      "Setup: only pre-commit of ari's git hooks is installed; ask the person to run 'ari install --git-hooks'.",
    ]);
  });

  test("a hooks-only manifest adds --hooks, and a skill place no listed agent reads adds a reader", async () => {
    writeManifest(repo, { agents: ["claude", "cursor"], skills: [] });
    writeUserHooks(repo, "claude");
    expect(setupLines((await answer("cursor")).context)).toEqual([
      "Setup: ari's user hooks for Cursor are missing; ask the person to run 'ari install --scope user --agent claude,cursor --hooks'.",
    ]);

    writeManifest(repo, { agents: ["claude"], skills: ["claude", "agents"] });
    writeUserSkill(repo, "claude");
    expect(setupLines((await answer("codex")).context)).toEqual([
      "Setup: ari's user skill for Codex, Gemini CLI and Copilot CLI is missing, and no agent that ~/.ari/user-install.json lists reads it; ask the person to run 'ari install --scope user --agent claude,codex'.",
    ]);
    expect(setupLines((await answer("claude")).context)).toEqual([]);
  });
});

describe("what is not a setup problem", () => {
  test("a missing block, uninstalled project hooks and absent git hooks give no line", async () => {
    expect(setupLines((await answer("claude")).context)).toEqual([]);
    repo.write("AGENTS.md", "# Notes\n\n```\n<!-- ari:begin -->\n<!-- ari:end -->\n```\n");
    expect(setupLines((await answer("claude")).context)).toEqual([]);
  });

  test("git hooks give a line only where ari install --git-hooks can fix them", async () => {
    const commit = writeGitHook(repo, "pre-commit");
    const push = writeGitHook(repo, "pre-push");
    expect(setupLines((await answer("claude")).context)).toEqual([]);
    chmodSync(push, NOT_EXECUTABLE);
    expect(setupLines((await answer("claude")).context)).toEqual([
      "Setup: ari's git hooks are not executable; ask the person to run 'ari install --git-hooks'.",
    ]);
    writeGitHook(repo, "pre-push", "#!/bin/sh\n# ari:managed\nexec ari verify --old\n");
    expect(setupLines((await answer("claude")).context)).toEqual([
      "Setup: ari's git hooks are outdated; ask the person to run 'ari install --git-hooks'.",
    ]);
    writeGitHook(repo, "pre-push", "#!/bin/sh\nexec make lint\n");
    expect(setupLines((await answer("claude")).context)).toEqual([]);

    rmSync(push);
    expect(setupLines((await answer("claude")).context)).toEqual([
      "Setup: only pre-commit of ari's git hooks is installed; ask the person to run 'ari install --git-hooks'.",
    ]);
    repo.write("lefthook.yml", "pre-commit:\n");
    expect(setupLines((await answer("claude")).context)).toEqual([]);
    rmSync(join(repo.root, "lefthook.yml"));
    await repo.git("config", "core.hooksPath", ".githooks");
    expect(setupLines((await answer("claude")).context)).toEqual([]);
    expect(existsSync(commit)).toBe(true);
  });

  test("a file that cannot be read gives no line and the session start still works", async () => {
    writeManifest(repo, { agents: ["claude"], skills: [] });
    writeHome(repo, ".claude/settings.json", "{ not json");
    const result = await start("claude");
    expect(setupLines(result.stdout)).toEqual([]);
    expect(result.stdout).toContain("Rules:");
  });

  test("the check starts no process: the git calls are the same with and without problems", async () => {
    const shim = gitShim(repo);
    const env = { PATH: `${shim.directory}:${cliEnv(repo).PATH}` };
    await start("claude", { env });
    const clean = shim.calls().length;

    writeManifest(repo, { agents: ["claude"], skills: ["claude"] });
    writeOutdatedProjectHooks(repo, "claude");
    writeGitHook(repo, "pre-commit");
    repo.write("AGENTS.md", "<!-- ari:begin -->\nold text\n<!-- ari:end -->\n");
    const before = shim.calls().length;
    const answered = answerOf("claude", (await start("claude", { env })).stdout);
    expect(setupLines(answered.context)).toHaveLength(1);
    expect(answered.notice).not.toBeNull();
    expect(shim.calls().length - before).toBe(clean);
  });
});
