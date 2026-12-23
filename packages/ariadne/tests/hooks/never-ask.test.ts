import { afterAll, beforeAll, describe, expect, jest, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOOK_ADAPTERS } from "../../src/services/hooks/adapters";
import { evaluateHook } from "../../src/services/hooks/policy";
import { hookAdapter } from "../../src/services/hooks/registry";
import type { HookAdapter, HookEvent, HookInput } from "../../src/services/hooks/types";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { seededRepo, type TestRepo } from "../helpers/git-repo";

type Payload = Record<string, unknown>;
type Case = readonly [string, HookEvent, string, (cwd: string) => Payload];

const CLAUDE = hookAdapter("claude");
const DECISION_LIMIT_MILLISECONDS = 20_000;
const EXECUTABLE_MODE = 0o755;
const UNRESOLVED_WRITE = "bash -c 'rm -rf .ari'";
const LATE_EDIT_REASON = "ari could not check this in time; retry the edit";
const NO_PATH_REASON =
  "ari found no file path in the hook payload; retry the edit with your editor tool and a literal file path";
const NO_COMMAND_REASON = "ari found no command in the hook payload; retry the command";
const PERMISSION_HOOKS: readonly HookEvent[] = ["before-shell", "before-edit"];

let repo: TestRepo;
let outside: string;

beforeAll(async () => {
  repo = await seededRepo({ "src/app.ts": "a\n", "src/locked.ts": "frozen\n" }, { initialise: false });
  await expectOk(repo, ["install"]);
  await startedTask(repo, {
    checks: { app: { run: "test -f src/app.ts" } },
    criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
    lock: ["src/locked.ts"],
    scope: ["src/**"],
    title: "Add the feature",
  });
  outside = realpathSync(mkdtempSync(join(tmpdir(), "ari-never-ask-")));
});

afterAll(() => {
  rmSync(outside, { force: true, recursive: true });
  repo.dispose();
});

function input(event: HookEvent, fields: Partial<HookInput> = {}): HookInput {
  return { command: null, cwd: repo.root, event, paths: [], tool: null, ...fields };
}

function commandPayload({ name }: HookAdapter, command: string, cwd: string): Payload {
  switch (name) {
    case "cursor":
      return { command, cwd };
    case "copilot":
      return { cwd, toolArgs: JSON.stringify({ command }), toolName: "bash" };
    case "gemini":
      return { cwd, tool_input: { command }, tool_name: "run_shell_command" };
    default:
      return { cwd, tool_input: { command }, tool_name: "Bash" };
  }
}

function emptyPayload({ name }: HookAdapter, event: HookEvent, cwd: string): Payload {
  if (event === "before-shell") return { cwd, tool_input: {} };
  return { cwd, tool_input: {}, tool_name: name === "codex" ? "apply_patch" : "Edit" };
}

function formerAskCases(): Case[] {
  return HOOK_ADAPTERS.flatMap((adapter) => {
    const events = PERMISSION_HOOKS.filter((event) => adapter.registrations.some((entry) => entry.event === event));
    return events.flatMap((event): Case[] => [
      ...(event === "before-shell"
        ? [
            [
              adapter.name,
              event,
              "an unresolved write",
              (cwd: string) => commandPayload(adapter, UNRESOLVED_WRITE, cwd),
            ] as const,
          ]
        : []),
      [adapter.name, event, "an empty payload", (cwd: string) => emptyPayload(adapter, event, cwd)] as const,
    ]);
  });
}

describe("a decision that is not ready in time", () => {
  test("denies an edit with a reason to retry it", async () => {
    jest.useFakeTimers();
    try {
      const outcome = evaluateHook(input("before-edit", { paths: ["src/app.ts"] }), CLAUDE);
      jest.advanceTimersByTime(DECISION_LIMIT_MILLISECONDS);
      expect(await outcome).toEqual({
        decision: { kind: "deny", reason: LATE_EDIT_REASON },
        expired: true,
        warning: "ari hook ran out of time",
      });
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("a payload without a path or a command", () => {
  test("denies an edit inside an ari project with a reason to retry it with a literal path", async () => {
    const { decision } = await evaluateHook(input("before-edit"), CLAUDE);

    expect(decision).toEqual({ kind: "deny", reason: NO_PATH_REASON });
  });

  test("denies a command inside an ari project with a reason to retry it", async () => {
    const { decision } = await evaluateHook(input("before-shell"), CLAUDE);

    expect(decision).toEqual({ kind: "deny", reason: NO_COMMAND_REASON });
  });

  test("still allows outside any repository", async () => {
    const { decision } = await evaluateHook(input("before-shell", { cwd: outside }), CLAUDE);

    expect(decision).toEqual({ kind: "allow" });
  });
});

describe("no agent receives an ask", () => {
  test.each(formerAskCases())("%s %s answers without an ask for %s", async (agent, event, _what, payload) => {
    const result = await ari(repo, ["hook", agent, event], { stdin: JSON.stringify(payload(repo.root)) });

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim()).not.toBe("");
    expect(result.stdout).not.toContain('"ask"');
    if (agent === "claude") {
      expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
    }
  });
});

describe("the project lookup of a permission hook", () => {
  test("starts git once in a single repository with an active task", async () => {
    const bin = join(outside, "counted");
    const log = join(outside, "git.log");
    const git = Bun.which("git") ?? "git";
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${git}" "$@"\n`);
    chmodSync(join(bin, "git"), EXECUTABLE_MODE);
    const counted = { ...repo, env: { ...repo.env, PATH: `${bin}:${repo.env.PATH ?? ""}` } };
    const payload = { cwd: repo.root, tool_input: { command: "ls src" }, tool_name: "Bash" };

    const result = await ari(counted, ["hook", "claude", "before-shell"], { stdin: JSON.stringify(payload) });

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(readFileSync(log, "utf8").trim().split("\n")).toHaveLength(1);
  });
});
