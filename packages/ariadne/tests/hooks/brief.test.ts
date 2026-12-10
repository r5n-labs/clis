import { describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createTask } from "../../src/services/workflow";
import { ari, ariJson } from "../helpers/cli";
import { createRepo, perTestRepo, seededRepo } from "../helpers/git-repo";
import { clock, readyContract } from "../helpers/tasks";
import { activeTask, addEntries, basicTask, doneTask, entry } from "../memory/helpers";

type Snapshot = { id: string };

const NO_TASKS_LINE = "No Ariadne tasks yet. Create one with 'ari task --new \"<title>\"'.";
const BYTE_LIMIT = 700;
const FIXED_PART = "Next: ";
const PART_BREAK = `\n\n${FIXED_PART}`;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

async function sessionStart(): Promise<{ exitCode: number; stdout: string; stderr: string; fixed: string }> {
  const result = await ari(repo, ["hook", "claude", "session-start"], {
    stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
  });
  const [brief, fixed] = parts(result.stdout.trimEnd());
  return { exitCode: result.exitCode, fixed, stderr: result.stderr, stdout: brief };
}

function parts(text: string): [string, string] {
  if (text.startsWith(FIXED_PART)) return ["", text];
  const end = text.indexOf(PART_BREAK);
  return end === -1 ? [text, ""] : [text.slice(0, end), text.slice(end + 2)];
}

function configure(settings: Record<string, unknown>): void {
  repo.write(".ari/config.json", JSON.stringify(settings));
}

function bytes(text: string): number {
  return Buffer.byteLength(text, "utf8");
}

async function populate(): Promise<{ active: string; ready: string; snapshot: string }> {
  const finished = await doneTask(repo, "Delta finished", "src/delta.txt");
  const active = await activeTask(repo, basicTask("Epsilon task"));
  const snapshot = await ariJson<Snapshot>(repo, ["memory", "--snapshot", "--task", active, "--reason", "mid-way"]);
  await ariJson<Snapshot>(repo, ["memory", "--snapshot", "--task", finished, "--reason", "newest of all"]);
  rmSync(join(repo.root, ".git/ari/active.json"));
  const ready = await readyContract(repo, basicTask("Alpha work"));
  await readyContract(repo, basicTask("Gamma waits", { depends: [ready] }));
  await createTask(repo.root, "Beta draft", { clock });
  await repo.commitAll("tasks");
  addEntries(
    repo,
    entry({ id: "use-bun", kind: "constraint", text: "Use Bun for every script" }),
    entry({ id: "ship-small", kind: "decision", text: "Ship small changes\nwith a clear reason" }),
    entry({ id: "scoped-rule", kind: "constraint", scope: ["src/**"], text: "Only for src" }),
    entry({ id: "plain-fact", kind: "fact", text: "The sky is blue" }),
    entry({ id: "old-decision", kind: "decision", status: "archived", text: "Retired" }),
  );
  return { active, ready, snapshot: snapshot.id };
}

describe("session-start without an active task", () => {
  test("says in one line that a repository has no tasks", async () => {
    const result = await sessionStart();

    expect(result).toMatchObject({ exitCode: 0, stderr: "", stdout: NO_TASKS_LINE });
    expect(result.fixed).toStartWith(FIXED_PART);
  });

  test("reaches every agent in its own format", async () => {
    const asGemini = await ari(repo, ["hook", "gemini", "session-start"], {
      stdin: JSON.stringify({ cwd: repo.root }),
    });
    const asCursor = await ari(repo, ["hook", "cursor", "session-start"], {
      stdin: JSON.stringify({ cwd: repo.root }),
    });

    const gemini = JSON.parse(asGemini.stdout).hookSpecificOutput.additionalContext as string;
    const cursor = JSON.parse(asCursor.stdout).additional_context as string;
    expect(parts(gemini)[0]).toBe(NO_TASKS_LINE);
    expect(parts(cursor)[0]).toBe(NO_TASKS_LINE);
  });

  test("prints nothing outside an initialised repository", async () => {
    const outside = await createRepo({ initialise: false });
    try {
      const result = await ari(outside, ["hook", "claude", "session-start"], {
        stdin: JSON.stringify({ cwd: outside.root }),
      });

      expect(result).toMatchObject({ exitCode: 0, stdout: "" });
    } finally {
      outside.dispose();
    }
  });

  test("lists the tasks that can be worked on, the latest snapshot of an active one and the rules without a scope", async () => {
    const { active, ready, snapshot } = await populate();

    const result = await sessionStart();

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe("");
    expect(result.stdout).toBe(
      [
        "No task is active in this worktree. Run 'ari next' for the next action.",
        "",
        "Tasks:",
        `- ${active}: Epsilon task (basic, active)`,
        `- ${ready}: Alpha work (basic, ready)`,
        "",
        `Latest snapshot of an active task: ${snapshot} of "${active}" (mid-way); 'ari memory --snapshots ${snapshot}' prints what it saved.`,
        "",
        "Constraints and decisions:",
        "- decision `ship-small`: Ship small changes with a clear reason",
        "- constraint `use-bun`: Use Bun for every script",
      ].join("\n"),
    );
  });

  test("says that nothing can start when every task is waiting or finished, and names no snapshot", async () => {
    await doneTask(repo, "Delta finished", "src/delta.txt");
    await ariJson<Snapshot>(repo, ["memory", "--snapshot", "--task", "delta-finished"]);
    await createTask(repo.root, "Beta draft", { clock });

    const result = await sessionStart();

    expect(result.stdout).toBe("No task is active in this worktree and none is ready to start. Run 'ari next'.");
  });

  test("cuts the brief to context.briefBytes by whole lines and says how many it left out", async () => {
    const ids = Array.from({ length: 12 }, (_, index) => `rule-${String(index + 1).padStart(2, "0")}`);
    addEntries(
      repo,
      ...ids.map((id) =>
        entry({ id, kind: "constraint", text: `Constraint ${id} written with some words, é and ą too` }),
      ),
    );
    configure({ context: { briefBytes: BYTE_LIMIT } });
    await readyContract(repo, basicTask("Alpha work"));

    const { stdout } = await sessionStart();

    expect(bytes(stdout)).toBeLessThanOrEqual(BYTE_LIMIT);
    const lines = stdout.split("\n");
    const kept = lines.filter((line) => line.startsWith("- constraint"));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(ids.length);
    expect(kept.map((line) => line.slice("- constraint `".length, "- constraint `rule-01".length))).toEqual(
      ids.slice(0, kept.length),
    );
    expect(lines.at(-1)).toBe(
      `Left out to fit context.briefBytes: ${ids.length - kept.length} items. 'ari task' and 'ari memory' show everything.`,
    );
    expect(lines[0]).toStartWith("No task is active");
  });

  test.each([1, 40, 120])("never prints a brief of more than %i bytes", async (limit) => {
    await readyContract(repo, basicTask("Alpha work"));
    configure({ context: { briefBytes: limit } });

    const { exitCode, stdout } = await sessionStart();

    expect(exitCode).toBe(0);
    expect(bytes(stdout)).toBeLessThanOrEqual(limit);
  });

  test("prints only the fixed parts, with an empty stderr, when hooks.brief is false", async () => {
    await populate();
    configure({ hooks: { brief: false } });

    const result = await sessionStart();

    expect(result).toMatchObject({ exitCode: 0, stderr: "", stdout: "" });
    expect(result.fixed).toStartWith(FIXED_PART);
    expect(result.fixed).toContain("\nRules:\n");
    expect(result.fixed).toContain("\nMemory:\n");
  });

  test("leaves out what it cannot read, warns on stderr and still prints the rest", async () => {
    await readyContract(repo, basicTask("Alpha work"));
    repo.write(".ari/knowledge/broken.md", "this is not an entry\n");

    const result = await sessionStart();

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("ari left the knowledge out of the session brief");
    expect(result.stdout).toContain("- alpha-work: Alpha work (basic, ready)");
  });

  test("skips a damaged snapshot entry and names the newest readable one", async () => {
    const { active, snapshot } = await populate();
    const directory = join(repo.root, ".git/ari/snapshots");
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, "20990101T000000000Z.json"), "{ not json");

    const result = await sessionStart();

    expect(result.stderr).toBe("");
    expect(result.stdout).toContain(`Latest snapshot of an active task: ${snapshot} of "${active}"`);
  });
});

describe("the work of the brief", () => {
  test("reads at most the newest forty snapshot entries to find the snapshot of an active task", async () => {
    const { active, snapshot } = await populate();
    const directory = join(repo.root, ".git/ari/snapshots");
    const damaged = Array.from({ length: 40 }, (_, index) => `20990101T${String(index).padStart(9, "0")}Z`);
    for (const id of damaged) writeFileSync(join(directory, `${id}.json`), "{ not json");

    const beyond = await sessionStart();
    for (const id of damaged.slice(0, 2)) rmSync(join(directory, `${id}.json`));
    const within = await sessionStart();

    expect(beyond.stdout).not.toContain("Latest snapshot");
    expect(within.stdout).toContain(`Latest snapshot of an active task: ${snapshot} of "${active}"`);
  });
});

describe("session-start with an active task", () => {
  test("prints the context pack of the task, as before, whatever the brief settings say", async () => {
    const id = await activeTask(repo, basicTask("Epsilon task"));
    addEntries(repo, entry({ id: "use-bun", kind: "constraint", text: "Use Bun for every script" }));
    const packed = await sessionStart();

    configure({ hooks: { brief: false } });
    const quiet = await sessionStart();

    expect(packed.stdout).toStartWith(`# ${id}: Epsilon task\n`);
    expect(packed.stdout).toContain("use-bun");
    expect(packed.stdout).not.toContain("No task is active");
    expect(packed.stdout).not.toContain("Constraints and decisions:\n- constraint");
    expect(quiet.stdout.split("\n")[0]).toBe(`# ${id}: Epsilon task`);
  });
});
