import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type AriResult, ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import { noticesOf, writeManifest, writeNotices, writeOutdatedProjectHooks } from "../helpers/setup-check";
import { cacheFile, hoursAgo, NEWER_VERSION, RUNNING_VERSION, updateEnv, writeCache } from "../helpers/update";

type Next = { action: string; instruction: string; commands: string[] };
type Answer = { context: string; notice: string | null };
type Suggestion = { command: string; reason: string };
type Check = { name: string; status: string; detail: string; hint: string | null };

const REGISTRY = "http://127.0.0.1:9/";
const APPLY = "ari update --apply";
const AVAILABLE = `Ariadne ${NEWER_VERSION} is available (this is ${RUNNING_VERSION})`;
const UPDATE_LINE = `Setup: ${AVAILABLE}; ask the person to run '${APPLY}'.`;
const UPDATE_NOTICE = `ari: ${AVAILABLE}. Run '${APPLY}'.`;
const PROJECT_LINE =
  "Setup: ari's project hooks for Claude Code are outdated; ask the person to run 'ari install --agent claude --hooks' (1 more: 'ari doctor').";
const SESSION_EVENT = { hook_event_name: "SessionStart", session_id: "s-1", transcript_path: "/tmp/t.jsonl" };
const USER_SETUP = "user setup";
const UPDATE_CHECK = "ari update";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function cached(target: TestRepo = repo): Record<string, string> {
  writeCache(target, { attemptedAt: hoursAgo(1), latest: NEWER_VERSION, registry: REGISTRY });
  return updateEnv(REGISTRY);
}

async function start(agent: string, env: Record<string, string>, target: TestRepo = repo): Promise<AriResult> {
  const result = await ari(target, ["hook", agent, "session-start"], {
    env,
    stdin: JSON.stringify({ cwd: target.root, source: "startup", ...SESSION_EVENT }),
  });
  expect(result.exitCode).toBe(0);
  return result;
}

async function answer(agent: string, env: Record<string, string>, target: TestRepo = repo): Promise<Answer> {
  const text = (await start(agent, env, target)).stdout.trimEnd();
  if (!text.startsWith("{")) return { context: text, notice: null };
  const parsed = JSON.parse(text) as { systemMessage?: string; hookSpecificOutput: { additionalContext: string } };
  return { context: parsed.hookSpecificOutput.additionalContext, notice: parsed.systemMessage ?? null };
}

function setupLines(text: string): string[] {
  return text.split("\n").filter((line) => line.startsWith("Setup:"));
}

describe("the update notice at session start", () => {
  test("is one setup line after the next action, and Claude Code's person sees it once a day in any repository", async () => {
    const env = cached();
    const next = await ariJson<Next>(repo, ["next"]);
    const cache = readFileSync(cacheFile(repo), "utf8");

    const first = await answer("claude", env);
    const lines = first.context.split("\n");
    expect(setupLines(first.context)).toEqual([UPDATE_LINE]);
    expect(lines[lines.indexOf(UPDATE_LINE) - 1]).toBe(`Run: ${next.commands.join(", ")}`);
    expect(first.notice).toBe(UPDATE_NOTICE);
    expect(Object.keys(noticesOf(repo) ?? {})).toEqual([UPDATE_NOTICE]);

    expect(await answer("claude", env)).toEqual({ context: first.context, notice: null });
    const other = await seededRepo({ "src/app.txt": "v1\n" });
    try {
      const otherEnv = cached(other);
      writeNotices(other, noticesOf(repo) ?? {});
      const elsewhere = await answer("claude", otherEnv, other);
      expect(setupLines(elsewhere.context)).toEqual([UPDATE_LINE]);
      expect(elsewhere.notice).toBeNull();
    } finally {
      other.dispose();
    }
    expect(readFileSync(cacheFile(repo), "utf8")).toBe(cache);
  });

  test("Codex CLI and Gemini CLI show the person the same notice", async () => {
    const env = cached();
    const codex = JSON.parse((await start("codex", env)).stdout);
    expect(codex.systemMessage).toBe(UPDATE_NOTICE);
    expect(setupLines(codex.hookSpecificOutput.additionalContext)).toEqual([UPDATE_LINE]);

    writeNotices(repo, {});
    expect(await answer("gemini", env)).toMatchObject({ notice: UPDATE_NOTICE });
  });

  test("comes after another setup problem, as its one more, never as a second line", async () => {
    const env = cached();
    writeOutdatedProjectHooks(repo, "claude");

    const started = await answer("claude", env);

    expect(setupLines(started.context)).toEqual([PROJECT_LINE]);
    expect(started.notice).toBe(
      "ari: ari's project hooks for Claude Code are outdated. Run 'ari install --agent claude --hooks' (1 more: run 'ari doctor').",
    );
  });

  test.each([
    ["an unattended run", { ARI_RUN: "run-1" }],
    ["ARI_UPDATE_CHECK=0", { ARI_UPDATE_CHECK: "0" }],
    ["NO_UPDATE_NOTIFIER", { NO_UPDATE_NOTIFIER: "1" }],
    ["CI", { CI: "true" }],
  ])("%s gives neither the line nor the notice", async (_name, extra) => {
    const env = { ...cached(), ...extra };

    const started = await answer("claude", env);

    expect(setupLines(started.context)).toEqual([]);
    expect(started.notice).toBeNull();
    expect(noticesOf(repo)).toBeNull();
  });

  test("'ari update --notify off' turns the line and the notice off", async () => {
    const env = cached();
    expect((await ari(repo, ["update", "--notify", "off", "--json"], { env })).exitCode).toBe(0);

    const started = await answer("claude", env);

    expect(setupLines(started.context)).toEqual([]);
    expect(started.notice).toBeNull();
  });
});

describe("bare ari and doctor", () => {
  test("bare ari shows one user setup row and one update row, outside a repository too", async () => {
    const env = cached();
    writeManifest(repo, { agents: ["claude"], skills: [] });
    const outside = join(repo.parent, "outside");
    mkdirSync(outside, { recursive: true });

    const result = await ari(repo, ["--help", "--json"], { cwd: outside, env });
    const rows = (JSON.parse(result.stdout) as { suggestions: Suggestion[] }).suggestions;

    expect(rows).toEqual([
      {
        command: "ari install --scope user --agent claude --hooks",
        reason: "ari's user hooks for Claude Code are missing",
      },
      { command: APPLY, reason: AVAILABLE },
    ]);
  });

  test("doctor reports the update in its own check and never inside user setup", async () => {
    const env = cached();

    const alone = await ariJson<{ checks: Check[] }>(repo, ["doctor"], { env });
    expect(alone.checks.filter((check) => check.name === USER_SETUP)).toEqual([]);
    expect(alone.checks.find((check) => check.name === UPDATE_CHECK)).toMatchObject({ hint: APPLY, status: "warn" });

    writeManifest(repo, { agents: [], skills: [] });
    const listed = await ariJson<{ checks: Check[] }>(repo, ["doctor"], { env });
    const userSetup = listed.checks.filter((check) => check.name === USER_SETUP);
    expect(userSetup).toHaveLength(1);
    expect(userSetup[0]?.status).toBe("ok");
    expect(userSetup[0]?.detail).not.toContain("Ariadne");
  });
});
