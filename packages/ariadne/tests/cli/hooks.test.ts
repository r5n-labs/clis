import { beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo, seededRepo } from "../helpers/git-repo";

type Expectation = { stdout: string } | { json: Record<string, unknown> } | { contains: string };
type HookCase = { name: string; agent: string; event: string; payload: (root: string) => object; expect: Expectation };

const TASK = "add-the-feature";
const MANY_FILES = 60;
const GIT_CALL_LIMIT = 20;
const PATCH_OUTSIDE = "*** Begin Patch\n*** Add File: docs/notes.md\n+hi\n*** End Patch\n";
const TWO_STAGE_PACK = [
  "name: twice",
  "description: Two passing stages",
  "stages:",
  "  - name: first",
  "    instruction: Do the first part.",
  "    gates: [{ kind: checks, select: all, expect: pass }, { kind: scope }]",
  "  - name: second",
  "    instruction: Do the second part.",
  "    gates: [{ kind: checks, select: all, expect: pass }, { kind: scope }]",
  "",
].join("\n");
const PATCH_INDENTED =
  "*** Begin Patch\n*** Update File: src/app.ts\n@@\n-a\n+b\n  *** Add File: docs/notes.md\n+hi\n*** End Patch\n";
const PATCH_INSIDE = "*** Begin Patch\n*** Update File: src/app.ts\n@@\n-a\n+b\n*** End Patch\n";

const repo = perTestRepo(() =>
  seededRepo({ "src/app.ts": "a\n", "src/locked.txt": "frozen\n" }, { initialise: false }),
);

beforeEach(async () => {
  await expectOk(repo, ["init"]);
});

async function startTask(pack?: string): Promise<void> {
  await startedTask(repo, {
    ...(pack === undefined ? {} : { pack }),
    checks: { app: { run: "test -f src/app.ts" } },
    criteria: [{ checks: ["app"], id: "AC-1", text: "The app exists" }],
    lock: ["src/locked.txt"],
    scope: ["src/**"],
    title: "Add the feature",
  });
}

async function hook(agent: string, event: string, payload: object): Promise<{ exitCode: number; stdout: string }> {
  const result = await ari(repo, ["hook", agent, event], { stdin: JSON.stringify(payload) });
  return { exitCode: result.exitCode, stdout: result.stdout.trim() };
}

function denial(reason: string): Expectation {
  return { contains: reason };
}

const DECISIONS: HookCase[] = [
  {
    agent: "claude",
    event: "before-edit",
    expect: { stdout: "" },
    name: "Claude Code may write inside the scope",
    payload: (root) => ({ cwd: root, tool_input: { file_path: join(root, "src/new.ts") }, tool_name: "Write" }),
  },
  {
    agent: "claude",
    event: "before-edit",
    expect: {
      json: {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: `docs/notes.md is outside the scope of task "${TASK}" (src/**); change the scope with a contract edit and 'ari amend ${TASK} --reason <text>', or ask a human`,
        },
      },
    },
    name: "Claude Code may not edit outside the scope",
    payload: (root) => ({ cwd: root, tool_input: { file_path: join(root, "docs/notes.md") }, tool_name: "Edit" }),
  },
  {
    agent: "claude",
    event: "before-edit",
    expect: denial(`src/locked.txt is locked by task \\"${TASK}\\"`),
    name: "Claude Code may not edit a locked file inside the scope",
    payload: (root) => ({ cwd: root, tool_input: { file_path: join(root, "src/locked.txt") }, tool_name: "Edit" }),
  },
  {
    agent: "claude",
    event: "before-edit",
    expect: denial(`.ari/tasks/${TASK}.json is written only by ari`),
    name: "Claude Code may not edit a task record",
    payload: (root) => ({
      cwd: root,
      tool_input: { file_path: join(root, `.ari/tasks/${TASK}.json`) },
      tool_name: "Write",
    }),
  },
  {
    agent: "claude",
    event: "before-edit",
    expect: { stdout: "" },
    name: "Claude Code may edit the task contract",
    payload: (root) => ({
      cwd: root,
      tool_input: { file_path: join(root, `.ari/tasks/${TASK}.md`) },
      tool_name: "Edit",
    }),
  },
  {
    agent: "claude",
    event: "before-shell",
    expect: denial("'ari approve' records a human approval"),
    name: "Claude Code may not approve its own stage",
    payload: (root) => ({ cwd: root, tool_input: { command: `cd src && ari approve ${TASK}` }, tool_name: "Bash" }),
  },
  {
    agent: "claude",
    event: "before-shell",
    expect: { stdout: "" },
    name: "Claude Code may write to its own streams",
    payload: (root) => ({
      cwd: root,
      tool_input: { command: "bun test 2> /dev/stdout | tee /dev/stderr > /dev/fd/2; echo x > /dev/tty" },
      tool_name: "Bash",
    }),
  },
  {
    agent: "claude",
    event: "before-shell",
    expect: denial("'git commit --no-verify' skips ari's pre-commit scope check"),
    name: "Claude Code may not skip the commit hooks from PowerShell",
    payload: (root) => ({
      cwd: root,
      tool_input: { command: "git commit --no-verify -m wip" },
      tool_name: "PowerShell",
    }),
  },
  {
    agent: "claude",
    event: "before-shell",
    expect: { stdout: "" },
    name: "Claude Code may run ordinary commands",
    payload: (root) => ({ cwd: root, tool_input: { command: "git commit -m wip" }, tool_name: "Bash" }),
  },
  {
    agent: "claude",
    event: "before-edit",
    expect: denial("docs/notes.ipynb is outside the scope"),
    name: "Claude Code may not edit a notebook outside the scope",
    payload: (root) => ({
      cwd: root,
      tool_input: { new_source: "x", notebook_path: join(root, "docs/notes.ipynb") },
      tool_name: "NotebookEdit",
    }),
  },
  {
    agent: "claude",
    event: "before-shell",
    expect: denial("docs/notes.md is outside the scope"),
    name: "Claude Code may not write outside the scope from its Monitor tool",
    payload: (root) => ({ cwd: root, tool_input: { command: "echo x > docs/notes.md" }, tool_name: "Monitor" }),
  },
  {
    agent: "claude",
    event: "before-shell",
    expect: denial('"permissionDecision":"ask"'),
    name: "Claude Code asks the user about a command ari does not resolve",
    payload: (root) => ({ cwd: root, tool_input: { command: "bash -c 'rm -rf .ari'" }, tool_name: "Bash" }),
  },
  {
    agent: "codex",
    event: "before-shell",
    expect: denial('"permissionDecision":"deny"'),
    name: "Codex refuses a command ari does not resolve, because it does not support asking",
    payload: (root) => ({ cwd: root, tool_input: { command: "bash -c 'rm -rf .ari'" }, tool_name: "Bash" }),
  },
  {
    agent: "claude",
    event: "before-edit",
    expect: denial('"permissionDecision":"ask"'),
    name: "Claude Code asks about an edit payload without a path",
    payload: (root) => ({ cwd: root, tool_input: {}, tool_name: "Edit" }),
  },
  {
    agent: "gemini",
    event: "before-shell",
    expect: denial('{"decision":"deny","reason":"docs/notes.md is outside the scope'),
    name: "Gemini CLI shell commands run in the payload's dir_path",
    payload: (root) => ({
      cwd: root,
      tool_input: { command: "echo x > notes.md", dir_path: "docs" },
      tool_name: "run_shell_command",
    }),
  },
  {
    agent: "codex",
    event: "before-edit",
    expect: denial('"permissionDecision":"deny"'),
    name: "Codex may not add a file outside the scope through apply_patch",
    payload: (root) => ({ cwd: root, tool_input: { command: PATCH_OUTSIDE }, tool_name: "apply_patch" }),
  },
  {
    agent: "codex",
    event: "before-edit",
    expect: denial('"permissionDecision":"deny"'),
    name: "Codex may not indent a patch's file header past the scope check",
    payload: (root) => ({ cwd: root, tool_input: { command: PATCH_INDENTED }, tool_name: "apply_patch" }),
  },
  {
    agent: "codex",
    event: "before-edit",
    expect: { stdout: "" },
    name: "Codex may patch a file inside the scope",
    payload: (root) => ({ cwd: root, tool_input: { command: PATCH_INSIDE }, tool_name: "apply_patch" }),
  },
  {
    agent: "codex",
    event: "before-shell",
    expect: denial("'git commit --no-verify' skips ari's pre-commit scope check"),
    name: "Codex may not skip the commit hooks",
    payload: (root) => ({ cwd: root, tool_input: { command: "git commit --no-verify -m wip" }, tool_name: "Bash" }),
  },
  {
    agent: "gemini",
    event: "before-edit",
    expect: denial('{"decision":"deny","reason":"docs/notes.md is outside the scope'),
    name: "Gemini CLI paths resolve against the payload's cwd",
    payload: (root) => ({
      cwd: join(root, "src"),
      tool_input: { file_path: "../docs/notes.md" },
      tool_name: "write_file",
    }),
  },
  {
    agent: "gemini",
    event: "before-shell",
    expect: denial('{"decision":"deny","reason":"\'ari approve\''),
    name: "Gemini CLI may not approve its own stage",
    payload: (root) => ({ cwd: root, tool_input: { command: `ari approve ${TASK}` }, tool_name: "run_shell_command" }),
  },
  {
    agent: "cursor",
    event: "before-shell",
    expect: { json: { permission: "allow" } },
    name: "Cursor gets an explicit allow, because an empty answer blocks its permission hooks",
    payload: (root) => ({ command: "git status", cwd: root }),
  },
  {
    agent: "cursor",
    event: "before-shell",
    expect: denial('"permission":"deny"'),
    name: "Cursor may not skip the commit hooks",
    payload: (root) => ({ command: "git commit -anm wip", cwd: root }),
  },
  {
    agent: "copilot",
    event: "before-shell",
    expect: denial('"permissionDecision":"deny"'),
    name: "Copilot CLI tool arguments arrive as a JSON string",
    payload: (root) => ({ cwd: root, toolArgs: JSON.stringify({ command: `ari approve ${TASK}` }), toolName: "bash" }),
  },
  {
    agent: "copilot",
    event: "before-shell",
    expect: { json: { permissionDecision: "allow" } },
    name: "Copilot CLI gets an explicit allow, because its pre-tool hooks fail closed",
    payload: (root) => ({ cwd: root, toolArgs: JSON.stringify({ command: "ls" }), toolName: "bash" }),
  },
];

describe("hook decisions with an active task", () => {
  test.each(DECISIONS.map((entry) => [entry.name, entry] as const))("%s", async (_name, entry) => {
    await startTask();
    const result = await hook(entry.agent, entry.event, entry.payload(repo.root));
    expect(result.exitCode).toBe(0);
    if ("stdout" in entry.expect) expect(result.stdout).toBe(entry.expect.stdout);
    if ("json" in entry.expect) expect(JSON.parse(result.stdout)).toEqual(entry.expect.json);
    if ("contains" in entry.expect) expect(result.stdout).toContain(entry.expect.contains);
  });
});

describe("a command that writes many ignored files", () => {
  test("starts git a bounded number of times", async () => {
    const log = join(repo.parent, "git.log");
    const bin = join(repo.parent, "counted");
    const git = Bun.which("git") ?? "git";
    const files = Array.from({ length: MANY_FILES }, (_, file) => `dist/file-${file}.js`).join(" ");
    repo.write(".gitignore", "dist/\n");
    await startTask();
    mkdirSync(bin);
    writeFileSync(join(bin, "git"), `#!/bin/sh\necho >> "${log}"\nexec "${git}" "$@"\n`);
    chmodSync(join(bin, "git"), 0o755);
    const counted = { ...repo, env: { ...repo.env, PATH: `${bin}:${repo.env.PATH ?? ""}` } };
    const payload = { cwd: repo.root, tool_input: { command: `touch ${files} && rm ${files}` }, tool_name: "Bash" };

    const result = await ari(counted, ["hook", "claude", "before-shell"], { stdin: JSON.stringify(payload) });

    expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    expect(readFileSync(log, "utf8").split("\n").length).toBeLessThan(GIT_CALL_LIMIT);
  });
});

describe("stop", () => {
  test("blocks once per tree, and allows once 'ari done' has passed for the current tree", async () => {
    repo.write(".ari/packs/twice.yaml", TWO_STAGE_PACK);
    await startTask("twice");
    const payload = { cwd: repo.root, stop_hook_active: false };

    const first = await hook("claude", "stop", payload);
    expect(JSON.parse(first.stdout)).toMatchObject({ decision: "block" });
    expect(first.stdout).toContain("ari done");
    expect((await hook("claude", "stop", payload)).stdout).toBe("");

    repo.write("src/app.ts", "b\n");
    expect(JSON.parse((await hook("claude", "stop", payload)).stdout)).toMatchObject({ decision: "block" });

    expect(await ariJson<{ outcome: string }>(repo, ["done"])).toMatchObject({ outcome: "advanced" });
    expect((await hook("claude", "stop", payload)).stdout).toBe("");

    repo.write("src/app.ts", "c\n");
    expect(JSON.parse((await hook("claude", "stop", payload)).stdout)).toMatchObject({ decision: "block" });
  });

  test.each([
    ["codex", { decision: "block" }, {}],
    ["gemini", { decision: "deny" }, null],
    ["cursor", { followup_message: expect.stringContaining("ari done") }, {}],
    ["copilot", { decision: "block" }, null],
  ] as const)("%s gets its own block and allow shapes", async (agent, blocked, allowed) => {
    await startTask();
    const payload = { cwd: repo.root };
    expect(JSON.parse((await hook(agent, "stop", payload)).stdout)).toMatchObject(blocked);
    const second = (await hook(agent, "stop", payload)).stdout;
    expect(allowed === null ? second : JSON.parse(second)).toEqual(allowed === null ? "" : allowed);
  });
});

describe("other events", () => {
  test("after-tool appends edits and commands to the task's journal", async () => {
    await startTask();
    await hook("claude", "after-tool", {
      cwd: repo.root,
      tool_input: { file_path: join(repo.root, "src/app.ts") },
      tool_name: "Write",
    });
    await hook("codex", "after-tool", { cwd: repo.root, tool_input: { command: "bun test" }, tool_name: "Bash" });

    const journal = readFileSync(join(repo.root, ".git/ari/journal", `${TASK}.jsonl`), "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { type: string; detail: object });
    expect(journal.map(({ detail, type }) => ({ detail, type }))).toEqual([
      { detail: { paths: ["src/app.ts"] }, type: "edit" },
      { detail: { command: "bun test" }, type: "shell" },
    ]);
  });

  test.each([
    ["claude", (text: string) => text],
    ["codex", (text: string) => text],
    ["gemini", (text: string) => JSON.parse(text).hookSpecificOutput.additionalContext],
    ["cursor", (text: string) => JSON.parse(text).additional_context],
    ["copilot", (text: string) => JSON.parse(text).additionalContext],
  ] as const)("session-start gives %s the task's context pack", async (agent, contextOf) => {
    await startTask();
    const context = contextOf((await hook(agent, "session-start", { cwd: repo.root, source: "startup" })).stdout);
    expect(context).toContain(TASK);
    expect(context).toContain("src/**");
  });

  test("every event allows when no task is active, except edits to ari's records, and session-start gives the brief", async () => {
    const edit = (path: string) => ({
      cwd: repo.root,
      tool_input: { file_path: join(repo.root, path) },
      tool_name: "Write",
    });
    expect((await hook("claude", "before-edit", edit("docs/anything.md"))).stdout).toBe("");
    expect((await hook("claude", "stop", { cwd: repo.root })).stdout).toBe("");
    expect((await hook("claude", "session-start", { cwd: repo.root })).stdout).toBe(
      [
        "No Ariadne tasks yet. Create one with 'ari new \"<title>\"'.",
        "",
        "Next: Create a task and write its contract: scope, criteria and checks.",
        'Run: ari new "<title>"',
        "Rules:",
        "- Change only files inside the active task's scope.",
        "- Run 'ari check' before 'ari done', and fix what it reports.",
        "- Never run 'ari approve', 'ari amend', 'ari resolve' or 'ari trust': people run them.",
        `- When you are stuck, run 'ari block <id> --reason "<question>"' and stop.`,
        "Memory:",
        "- Before you design or decide, run 'ari knowledge search <query>'.",
        `- Record what you learn with 'ari note "<text>"'; add '--global --kind <fact|decision|constraint|pattern|gotcha>' for what outlives the task.`,
        `- Run 'ari snapshot --reason "<why>"' before a risky change and before you ask a person to approve a design; after a reset, 'ari snapshot list' and 'ari snapshot show <id>' print the saved plan.`,
        "- Never put tokens, credentials, private host names or personal data into a note: .ari/tasks/ and .ari/knowledge/ are committed, and the sleep pass can promote notes into knowledge.",
      ].join("\n"),
    );
    expect((await hook("claude", "before-edit", edit(".ari/config.json"))).stdout).toContain("written only by ari");
  });

  test("outside an initialised repository every event allows", async () => {
    const outside = await createRepo({ initialise: false });
    try {
      const payload = { cwd: outside.root, tool_input: { file_path: join(outside.root, ".ari/config.json") } };
      expect((await hook("claude", "before-edit", payload)).stdout).toBe("");
    } finally {
      outside.dispose();
    }
  });

  test("a payload ari cannot read denies edits and commands instead of failing open", async () => {
    const result = await ari(repo, ["hook", "claude", "before-shell"], { stdin: "not json" });
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
  });

  test("unknown events and events an adapter lacks are usage errors", async () => {
    expect((await hook("claude", "before-lunch", {})).exitCode).toBe(2);
    expect((await hook("copilot", "before-edit", {})).exitCode).toBe(2);
    expect((await hook("vim", "stop", {})).exitCode).toBe(2);
  });
});

describe("ari hooks install", () => {
  test("merges into existing Claude Code settings without clobbering them, idempotently", async () => {
    const userHook = { hooks: [{ command: "./guard.sh", type: "command" }], matcher: "Bash" };
    const staleAri = { hooks: [{ command: "ari hook claude before-edit", type: "command" }], matcher: "Edit" };
    repo.write(
      ".claude/settings.json",
      `${JSON.stringify({ hooks: { PreToolUse: [userHook, staleAri] }, model: "opus" }, null, 2)}\n`,
    );

    const installed = await ariJson<{ action: string }>(repo, ["hooks", "install", "--agent", "claude"]);
    expect(installed.action).toBe("updated");
    const settings = JSON.parse(repo.read(".claude/settings.json"));
    expect(settings.model).toBe("opus");
    expect(settings.hooks.PreToolUse).toEqual([
      userHook,
      {
        hooks: [{ command: "ari hook claude before-edit", onFailure: "block", timeout: 30, type: "command" }],
        matcher: "Edit|Write|NotebookEdit",
      },
      {
        hooks: [{ command: "ari hook claude before-shell", onFailure: "block", timeout: 30, type: "command" }],
        matcher: "Bash|PowerShell|Monitor",
      },
    ]);
    expect(settings.hooks.PostToolUse).toEqual([
      {
        hooks: [{ command: "ari hook claude after-tool", timeout: 30, type: "command" }],
        matcher: "Edit|Write|NotebookEdit|Bash|PowerShell|Monitor",
      },
    ]);

    const bytes = repo.read(".claude/settings.json");
    expect((await ariJson<{ action: string }>(repo, ["hooks", "install", "--agent", "claude"])).action).toBe(
      "unchanged",
    );
    expect(repo.read(".claude/settings.json")).toBe(bytes);
  });

  test("writes through a symlinked settings file and keeps the link", async () => {
    const shared = join(repo.parent, "dotfiles", "claude-settings.json");
    mkdirSync(join(repo.parent, "dotfiles"));
    writeFileSync(shared, `${JSON.stringify({ model: "opus" })}\n`);
    mkdirSync(join(repo.root, ".claude"));
    symlinkSync(shared, join(repo.root, ".claude/settings.json"));

    await expectOk(repo, ["hooks", "install", "--agent", "claude"]);

    expect(lstatSync(join(repo.root, ".claude/settings.json")).isSymbolicLink()).toBe(true);
    const settings = JSON.parse(readFileSync(shared, "utf8"));
    expect(settings.model).toBe("opus");
    expect(settings.hooks.Stop).toEqual([
      { hooks: [{ command: "ari hook claude stop", timeout: 120, type: "command" }] },
    ]);
  });

  test("keeps ari entries where they are when a user hook follows them", async () => {
    await expectOk(repo, ["hooks", "install", "--agent", "claude"]);
    const settings = JSON.parse(repo.read(".claude/settings.json"));
    const userStop = { hooks: [{ command: "user-stop", type: "command" }] };
    settings.hooks.Stop.push(userStop);
    repo.write(".claude/settings.json", `${JSON.stringify(settings, null, 2)}\n`);
    const bytes = repo.read(".claude/settings.json");

    const again = await ariJson<{ action: string }>(repo, ["hooks", "install", "--agent", "claude"]);

    expect(again.action).toBe("unchanged");
    expect(repo.read(".claude/settings.json")).toBe(bytes);
  });

  test.each([
    ["codex", ".codex/hooks.json", ["PreToolUse", "^apply_patch$", "before-edit"], ["Stop", undefined, "stop"]],
    [
      "gemini",
      ".gemini/settings.json",
      ["BeforeTool", "write_file|replace", "before-edit"],
      ["AfterAgent", "*", "stop"],
    ],
  ] as const)("writes %s hooks into %s", async (agent, file, edit, stop) => {
    await expectOk(repo, ["hooks", "install", "--agent", agent]);
    const { hooks } = JSON.parse(repo.read(file));
    for (const [event, matcher, normalised] of [edit, stop]) {
      expect(hooks[event]).toContainEqual(
        expect.objectContaining({
          hooks: [expect.objectContaining({ command: `ari hook ${agent} ${normalised}`, type: "command" })],
          ...(matcher === undefined ? {} : { matcher }),
        }),
      );
    }
  });

  test.each([
    ["cursor", ".cursor/hooks.json", "beforeShellExecution", "command", { failClosed: true }],
    ["copilot", ".github/hooks/ari.json", "preToolUse", "bash", {}],
  ] as const)("writes the flat version 1 format for %s", async (agent, file, event, key, failure) => {
    await expectOk(repo, ["hooks", "install", "--agent", agent]);
    const settings = JSON.parse(repo.read(file));
    expect(settings.version).toBe(1);
    expect(settings.hooks[event]).toEqual([
      expect.objectContaining({ [key]: `ari hook ${agent} before-shell`, ...failure }),
    ]);
  });

  const COMMENTED = [
    "{",
    "  // the team's theme",
    '  "theme": "GitHub", // dark',
    '  "hooks": {',
    '    "BeforeTool": [',
    '      { "matcher": "write_file", "hooks": [{ "type": "command", "command": "./guard.sh" }] } // ours',
    "    ]",
    "    /* more to come */",
    "  },",
    '  "url": "https://example.com/*not-a-comment*/"',
    "}",
    "",
  ].join("\n");

  test.each([
    [
      "claude",
      ".claude/settings.json",
      `${JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: "./s", type: "command" }] }] }, model: "opus" }, null, 2)}\n`,
    ],
    ["claude", ".claude/settings.json", '{"model":"opus"}\n'],
    ["claude", ".claude/settings.json", "{}\n"],
    ["claude", ".claude/settings.json", '{ "hooks": {} }'],
    ["claude", ".claude/settings.json", '{"hooks":{"Stop":[],"PreToolUse":[]}}\n'],
    ["cursor", ".cursor/hooks.json", '{ "version": 1 }\n'],
    ["cursor", ".cursor/hooks.json", '{\n\t"version": 1,\n\t"hooks": {\n\t\t"stop": [{ "command": "./x" }]\n\t}\n}\n'],
    ["gemini", ".gemini/settings.json", COMMENTED],
  ])("%s: uninstall gives the settings back byte for byte", async (agent, file, original) => {
    repo.write(file, original);
    await expectOk(repo, ["hooks", "install", "--agent", agent]);
    const installed = repo.read(file);
    for (const line of original.split("\n").filter((text) => text.includes("//") || text.includes("/*"))) {
      expect(installed).toContain(line.slice(line.search(/\/[/*]/)));
    }
    expect(await ariJson<object>(repo, ["hooks", "install", "--agent", agent])).toMatchObject({ action: "unchanged" });

    expect(await ariJson<object>(repo, ["hooks", "uninstall", "--agent", agent])).toEqual({
      action: "updated",
      agent,
      file,
    });

    expect(repo.read(file)).toBe(original);
    expect(await ariJson<object>(repo, ["hooks", "uninstall", "--agent", agent])).toMatchObject({
      action: "unchanged",
    });
  });

  test("uninstall keeps what changed after install, and the comments", async () => {
    const file = ".gemini/settings.json";
    const own = '{ "hooks": [{ "type": "command", "command": "./mine.sh" }] } // mine';
    repo.write(file, COMMENTED);
    await expectOk(repo, ["hooks", "install", "--agent", "gemini"]);
    const changed = repo.read(file).replace('"GitHub", // dark', '"Ayu", // light');
    repo.write(file, changed.replace(/(?<="AfterAgent": \[.*?\n {6}\})(?=\n)/s, `,\n      ${own}`));
    await expectOk(repo, ["hooks", "install", "--agent", "gemini"]);

    await expectOk(repo, ["hooks", "uninstall", "--agent", "gemini"]);

    const kept = COMMENTED.replace('"GitHub", // dark', '"Ayu", // light');
    const event = `"AfterAgent": [\n      ${own}\n    ]`;
    expect(repo.read(file)).toBe(
      kept.replace("    ]\n    /* more to come */", `    ],\n    /* more to come */\n    ${event}`),
    );
  });

  test("uninstall removes a settings file that holds nothing but ari's hooks", async () => {
    await expectOk(repo, ["hooks", "install", "--agent", "copilot"]);
    expect(await ariJson<object>(repo, ["hooks", "uninstall", "--agent", "copilot"])).toMatchObject({
      action: "removed",
    });
    expect(existsSync(join(repo.root, ".github/hooks/ari.json"))).toBe(false);
  });

  test("refuses agents whose hooks are in-process plugins", async () => {
    const result = await ari(repo, ["hooks", "install", "--agent", "opencode"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("in-process plugins");
  });
});

describe("git hooks", () => {
  const preCommit = (): string => join(repo.root, ".git/hooks/pre-commit");

  test("installs pre-commit and pre-push, and a second install changes nothing", async () => {
    const first = await ariJson<{ files: { hook: string; action: string }[] }>(repo, [
      "hooks",
      "install",
      "--agent",
      "git",
    ]);
    expect(first.files.map(({ action, hook: name }) => [name, action])).toEqual([
      ["pre-commit", "created"],
      ["pre-push", "created"],
    ]);
    expect(readFileSync(preCommit(), "utf8")).toContain("exec ari scope --staged");
    expect(readFileSync(join(repo.root, ".git/hooks/pre-push"), "utf8")).toContain("exec ari verify");
    const second = await ariJson<{ files: { action: string }[] }>(repo, ["hooks", "install", "--agent", "git"]);
    expect(second.files.map(({ action }) => action)).toEqual(["unchanged", "unchanged"]);
  });

  test("a managed hook that lost its executable bit is not installed, and install repairs it", async () => {
    await expectOk(repo, ["hooks", "install", "--agent", "git"]);
    chmodSync(preCommit(), 0o644);
    const { agents } = await ariJson<{ agents: { agent: string; installed: boolean }[] }>(repo, ["hooks", "list"]);
    expect(agents.find((agent) => agent.agent === "git")?.installed).toBe(false);

    const again = await ariJson<{ files: { action: string }[] }>(repo, ["hooks", "install", "--agent", "git"]);

    expect(again.files.map(({ action }) => action)).toEqual(["updated", "unchanged"]);
    expect(statSync(preCommit()).mode & 0o111).toBe(0o111);
  });

  test("uninstall removes ari's own hooks and no others", async () => {
    await expectOk(repo, ["hooks", "install", "--agent", "git"]);
    repo.write(".git/hooks/pre-commit", "#!/bin/sh\nmake lint\n");

    const result = await ariJson<{ files: { hook: string; action: string }[] }>(repo, [
      "hooks",
      "uninstall",
      "--agent",
      "git",
    ]);

    expect(result.files.map(({ action, hook: name }) => [name, action])).toEqual([
      ["pre-commit", "unchanged"],
      ["pre-push", "removed"],
    ]);
    expect(readFileSync(preCommit(), "utf8")).toBe("#!/bin/sh\nmake lint\n");
    expect(existsSync(join(repo.root, ".git/hooks/pre-push"))).toBe(false);
  });

  test("refuses beside lefthook and shows the lines to add", async () => {
    repo.write("lefthook.yml", "pre-commit:\n  commands: {}\n");
    const result = await ari(repo, ["hooks", "install", "--agent", "git"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("lefthook");
    expect(result.stderr).toContain("run: ari scope --staged");
    expect(result.stderr).toContain("run: ari verify");
    expect(existsSync(preCommit())).toBe(false);
  });

  test("refuses when core.hooksPath points elsewhere", async () => {
    await repo.git("config", "core.hooksPath", ".githooks");
    const result = await ari(repo, ["hooks", "install", "--agent", "git"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("core.hooksPath");
  });

  test("never overwrites an unmanaged hook", async () => {
    repo.write(".git/hooks/pre-commit", "#!/bin/sh\nmake lint\n");
    const result = await ari(repo, ["hooks", "install", "--agent", "git"]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Unmanaged git hooks already exist: pre-commit");
    expect(readFileSync(preCommit(), "utf8")).toBe("#!/bin/sh\nmake lint\n");
    expect(existsSync(join(repo.root, ".git/hooks/pre-push"))).toBe(false);
  });
});
