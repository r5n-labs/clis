import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOOK_FILES } from "../fixtures/ari-0.7/hooks";
import { type AriResult, ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { createRepo, perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import type { ContractFields } from "../helpers/tasks";

type Next = { action: string; instruction: string; commands: string[] };

const RULES = [
  "Rules:",
  "- Change only files inside the active task's scope.",
  "- Run 'ari check' before 'ari done', and fix what it reports.",
  "- Never run 'ari approve', 'ari amend', 'ari resolve' or 'ari trust': people run them.",
  `- When you are stuck, run 'ari block <id> --reason "<question>"' and stop.`,
].join("\n");
const MEMORY = [
  "Memory:",
  "- Before you design or decide, run 'ari knowledge search <query>'.",
  `- Record what you learn with 'ari note "<text>"'; add '--global --kind <fact|decision|constraint|pattern|gotcha>' for what outlives the task.`,
  `- Run 'ari snapshot --reason "<why>"' before a risky change and before you ask a person to approve a design; after a reset, 'ari snapshot list' and 'ari snapshot show <id>' print the saved plan.`,
  "- Never put tokens, credentials, private host names or personal data into a note: .ari/tasks/ and .ari/knowledge/ are committed, and the sleep pass can promote notes into knowledge.",
].join("\n");
const FIXED = `${RULES}\n${MEMORY}`;
const NO_TASKS_BRIEF = "No Ariadne tasks yet. Create one with 'ari new \"<title>\"'.";
const PEOPLE_ONLY = ["ari approve", "ari amend", "ari resolve", "ari trust"];
const ASK_A_PERSON = "ask a person to run";
const MISSING_STATE = "ari's hooks are installed here but .ari/ is missing; run 'ari doctor'.";
const SOURCES = ["startup", "resume", "clear", "compact", "fork"];
const SEALED = 0o000;
const OPEN = 0o755;
const CONTEXT_OF: Readonly<Record<string, (stdout: string) => string>> = {
  claude: (stdout) => stdout,
  codex: (stdout) => stdout,
  copilot: (stdout) => JSON.parse(stdout).additionalContext,
  cursor: (stdout) => JSON.parse(stdout).additional_context,
  gemini: (stdout) => JSON.parse(stdout).hookSpecificOutput.additionalContext,
};
const TASK: ContractFields = {
  checks: { feature: { run: "test -f src/feature.txt" } },
  criteria: [{ checks: ["feature"], id: "AC-1", text: "The feature file exists" }],
  scope: ["src/**"],
  title: "Add the feature",
};

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

async function sessionStart(agent: string, payload: object = {}, target: TestRepo = repo): Promise<AriResult> {
  return ari(target, ["hook", agent, "session-start"], {
    stdin: JSON.stringify({ cwd: target.root, source: "startup", ...payload }),
  });
}

async function contextOf(agent: string, payload: object = {}): Promise<{ text: string; stderr: string }> {
  const result = await sessionStart(agent, payload);
  expect(result.exitCode).toBe(0);
  return { stderr: result.stderr, text: (CONTEXT_OF[agent] ?? ((stdout) => stdout))(result.stdout.trimEnd()) };
}

function actionLines(next: Next): string {
  const run =
    next.action === "resolve"
      ? `Wait: a person answers with '${next.commands[0] ?? ""}'.`
      : `Run: ${next.commands.join(", ")}`;
  return `Next: ${next.instruction}\n${run}`;
}

function linesStarting(text: string, prefix: string): string[] {
  return text.split("\n").filter((line) => line.startsWith(prefix));
}

function expectNoPeopleOnlyCommand(text: string): void {
  for (const line of linesStarting(text, "Run:")) {
    for (const command of PEOPLE_ONLY) expect(line).not.toContain(command);
  }
  for (const line of linesStarting(text, "Next:")) {
    for (const command of PEOPLE_ONLY) {
      const at = line.indexOf(command);
      if (at !== -1) expect(line.slice(0, at)).toEndWith(`${ASK_A_PERSON} `);
    }
  }
}

describe("session-start in an initialised repository", () => {
  test.each(Object.keys(CONTEXT_OF))(
    "gives %s the brief, the next action, the rules and the memory lines",
    async (agent) => {
      const next = await ariJson<Next>(repo, ["next"]);

      const { stderr, text } = await contextOf(agent);

      expect(text).toBe(`${NO_TASKS_BRIEF}\n\n${actionLines(next)}\n${FIXED}`);
      expect(stderr).toBe("");
    },
  );

  test.each(SOURCES)(
    "answers Claude Code's %s source with the context pack of the active task first",
    async (source) => {
      await startedTask(repo, TASK);
      const pack = await ariJson<{ text: string }>(repo, ["context"]);
      const next = await ariJson<Next>(repo, ["next"]);

      const { stderr, text } = await contextOf("claude", { source });

      const tail = `\n\n${actionLines(next)}\n${FIXED}`;
      expect(text).toEndWith(tail);
      const first = text.slice(0, -tail.length);
      expect(first).toStartWith(pack.text.trimEnd());
      expect(first).toContain(" session {}");
      expect(first).toStartWith("# add-the-feature: Add the feature\n");
      expect(stderr).toBe("");
    },
  );

  test.each([
    ["spec-driven", "specify"],
    ["feature", "design"],
  ])("on the %s pack's %s stage no line tells the agent to run a people-only command", async (pack) => {
    await startedTask(repo, { ...TASK, pack });

    const { text } = await contextOf("claude");

    expect(linesStarting(text, "Run:")).toHaveLength(1);
    expectNoPeopleOnlyCommand(text);
  });

  test("a blocked task gets the wait line, which names the person's command, instead of a run line", async () => {
    const id = await startedTask(repo, TASK);
    await expectOk(repo, ["block", id, "--reason", "Which format?"]);

    const { text } = await contextOf("claude");

    expect(linesStarting(text, "Run:")).toEqual([]);
    expect(linesStarting(text, "Wait:")).toEqual([
      `Wait: a person answers with 'ari resolve ${id} --answer "<answer>"'.`,
    ]);
    expect(text).toEndWith(FIXED);
    expectNoPeopleOnlyCommand(text);
  });

  test("with hooks.brief false and no active task, and with no tasks at all, the fixed parts come with an empty stderr", async () => {
    const empty = await contextOf("claude");
    expect(empty.text).toEndWith(FIXED);
    expect(empty.stderr).toBe("");

    repo.write(".ari/config.json", JSON.stringify({ hooks: { brief: false } }));
    const quiet = await contextOf("claude");
    const next = await ariJson<Next>(repo, ["next"]);
    expect(quiet.text).toBe(`${actionLines(next)}\n${FIXED}`);
    expect(quiet.stderr).toBe("");
  });
});

describe("session-start when a part cannot be built", () => {
  test("a context pack that cannot be built is left out and stderr names it", async () => {
    await startedTask(repo, TASK);
    rmSync(join(repo.root, ".git/ari/journal"), { force: true, recursive: true });
    writeFileSync(join(repo.root, ".git/ari/journal"), "not a directory\n");

    const { stderr, text } = await contextOf("claude");

    expect(text).toStartWith("Next: ");
    expect(text).toEndWith(FIXED);
    expect(stderr).toContain("ari left the context pack out of the session start");
  });

  test("a next action that cannot be computed is left out and stderr names it", async () => {
    repo.write(
      ".ari/packs/two.yaml",
      "name: two\ndescription: Two stages\nstages:\n  - name: one\n    instruction: First.\n    gates:\n      - { kind: scope }\n  - name: two\n    instruction: Second.\n    gates:\n      - { kind: scope }\n",
    );
    await repo.commitAll("pack");
    const id = await startedTask(repo, { ...TASK, pack: "two" });
    const record = JSON.parse(repo.read(`.ari/tasks/${id}.json`));
    repo.write(`.ari/tasks/${id}.json`, JSON.stringify({ ...record, stage: 7 }));

    const { stderr, text } = await contextOf("claude");

    expect(linesStarting(text, "Next:")).toEqual([]);
    expect(text).toEndWith(FIXED);
    expect(stderr).toContain("ari left the next action out of the session start");
  });

  test("a brief whose tasks cannot be read still comes with the fixed parts, and stderr names what was left out", async () => {
    const tasks = join(repo.root, ".ari/tasks");
    mkdirSync(tasks, { recursive: true });
    chmodSync(tasks, SEALED);
    try {
      const { stderr, text } = await contextOf("claude");

      expect(text).toEndWith(FIXED);
      expect(stderr).toContain("session brief");
    } finally {
      chmodSync(tasks, OPEN);
    }
  });

  test.each<[string, () => () => void]>([
    [
      "is not valid JSON",
      () => {
        repo.write(".ari/config.json", "{");
        return () => {};
      },
    ],
    [
      "cannot be opened",
      () => {
        const config = join(repo.root, ".ari/config.json");
        chmodSync(config, SEALED);
        return () => chmodSync(config, OPEN);
      },
    ],
    [
      "is a directory",
      () => {
        const config = join(repo.root, ".ari/config.json");
        rmSync(config);
        mkdirSync(config);
        return () => {};
      },
    ],
  ])("a configuration that %s gives the fault line that names ari doctor", async (_case, damage) => {
    const restore = damage();
    try {
      for (const agent of ["claude", "cursor"]) {
        const { stderr, text } = await contextOf(agent);

        expect(text).toStartWith("ari cannot read this repository's Ariadne state: ");
        expect(text.split("\n")[0]).toEndWith("Run 'ari doctor'.");
        expect(text).toEndWith(FIXED);
        expect(stderr).not.toBe("");
      }
    } finally {
      restore();
    }
  });
});

describe("session-start where .ari/ is missing", () => {
  test("Claude Code's hooks without .ari/ give the rules, the memory lines and the fault line, also from a subdirectory", async () => {
    const bare = await createRepo({ initialise: false });
    try {
      const claude = HOOK_FILES.claude;
      if (claude === undefined) throw new Error("no captured Claude hooks");
      bare.write(claude.file, claude.text);
      bare.write("src/deep/file.txt", "x\n");

      for (const cwd of [bare.root, join(bare.root, "src/deep")]) {
        const result = await sessionStart("claude", { cwd }, bare);
        expect(result.exitCode).toBe(0);
        expect(result.stdout.trimEnd()).toBe(`${MISSING_STATE}\n${FIXED}`);
      }
      const other = await sessionStart("cursor", {}, bare);
      expect(other.stdout.trim()).toBe("{}");
    } finally {
      bare.dispose();
    }
  });

  test.each([
    ["claude", ""],
    ["cursor", "{}"],
  ])(
    "%s gets its allow answer outside a repository and where its hook file does not register ari",
    async (agent, allow) => {
      const outside = mkdtempSync(join(tmpdir(), "ari-outside-"));
      const bare = await createRepo({ initialise: false });
      try {
        const away = await ari(bare, ["hook", agent, "session-start"], {
          cwd: outside,
          stdin: JSON.stringify({ cwd: outside, source: "startup" }),
        });
        expect(away).toMatchObject({ exitCode: 0 });
        expect(away.stdout.trim()).toBe(allow);

        bare.write(".claude/settings.json", '{\n  "model": "opus"\n}\n');
        const unregistered = await sessionStart(agent, {}, bare);
        expect(unregistered.exitCode).toBe(0);
        expect(unregistered.stdout.trim()).toBe(allow);
      } finally {
        rmSync(outside, { force: true, recursive: true });
        bare.dispose();
      }
    },
  );
});
