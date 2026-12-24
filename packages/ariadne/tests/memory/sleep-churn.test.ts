import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { appendJournal, stateDirectory } from "../../src/services/store";
import { perTestRepo, seededRepo, type TestRepo } from "../helpers/git-repo";
import { AT } from "../helpers/tasks";
import {
  activeTask,
  addEntries,
  ari,
  ariJson,
  basicTask,
  configure,
  entry,
  ledgerIds,
  snapshotTree,
  statuses,
} from "./helpers";

type Archived = { id: string; reason: string; supersededBy: string | null };
type Pass = { archived: Archived[]; pruned: { task: string; events: number }[]; ledger: string | null };
type TaskFile = { status: string; journalStats: Record<string, number> | null; knowledgeUsed: string[] };

const DOCS = join(import.meta.dir, "..", "..");
const STALE = entry({ created: "2026-01-01", id: "stale-fact", scope: ["docs/**"], text: "Old trivia nobody reads." });
const ORIGINAL = entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." });
const COPY = entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." });
const KEPT_RULE = entry({ created: "2026-01-01", id: "old-rule", kind: "constraint", text: "Keep the old rule." });

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function knowledge(): Record<string, string> {
  return snapshotTree(join(repo.root, ".ari", "knowledge"));
}

function knowledgeFile(id: string): string {
  return join(repo.root, ".ari", "knowledge", `${id}.md`);
}

function journalPath(state: string, id: string): string {
  return join(state, "journal", `${id}.jsonl`);
}

function readRecord(id: string): TaskFile {
  return JSON.parse(readFileSync(join(repo.root, ".ari", "tasks", `${id}.json`), "utf8")) as TaskFile;
}

async function finishTask(target: TestRepo, title: string, file: string, readsContext: boolean): Promise<string> {
  const id = await activeTask(target, basicTask(title, { checks: { works: { run: `test -f ${file}` } } }));
  if (readsContext) expect(ari(target, "context").exitCode).toBe(0);
  target.write(file, "done\n");
  const done = ariJson<{ outcome: string }>(target, "done");
  expect(done).toMatchObject({ data: { outcome: "done" }, exitCode: 0 });
  await target.commitAll(`finish ${id}`);
  return id;
}

function pass(): Pass {
  const run = ariJson<Pass>(repo, "memory", "--sleep");
  expect(run.exitCode).toBe(0);
  return run.data;
}

describe("ari done and the sleep pass", () => {
  test("finishing a task writes no knowledge file, no ledger entry and no other task's journal", async () => {
    configure(repo, { decayAfterTasks: 1 });
    addEntries(repo, ORIGINAL, COPY, STALE, KEPT_RULE);
    const earlier = await finishTask(repo, "Earlier task", "src/earlier.txt", true);
    const state = await stateDirectory(repo.root);
    appendJournal(state, { at: AT, detail: { path: "src/earlier.txt" }, task: earlier, type: "edit" });
    const id = await activeTask(repo, basicTask("Ship it"));
    expect(ari(repo, "context").exitCode).toBe(0);
    repo.write("src/done.txt", "done\n");
    const before = knowledge();

    const done = ariJson<{ outcome: string }>(repo, "done");

    expect(done.exitCode).toBe(0);
    expect(done.data.outcome).toBe("done");
    expect(Object.keys(done.data)).not.toContain("sleep");
    expect(done.stderr).not.toContain("sleep pass");
    expect(knowledge()).toEqual(before);
    expect(ledgerIds(repo)).toEqual([]);
    expect(existsSync(journalPath(state, earlier))).toBe(true);
    expect(existsSync(journalPath(state, id))).toBe(false);
    expect(readRecord(id)).toMatchObject({ journalStats: { context: 1, done: 1 }, status: "done" });

    const consolidated = pass();

    expect(consolidated.archived).toEqual([
      { id: "build-b", reason: "duplicate", supersededBy: "build-a" },
      { id: "stale-fact", reason: "decay", supersededBy: null },
    ]);
    expect(consolidated.pruned).toEqual([{ events: 1, task: earlier }]);
    expect(ledgerIds(repo)).toHaveLength(1);
  });

  test("a pass rewrites only the entries it archives, and a second pass right after changes nothing", async () => {
    configure(repo, { decayAfterTasks: 1 });
    addEntries(repo, ORIGINAL, COPY, STALE, KEPT_RULE);
    await finishTask(repo, "Ship it", "src/done.txt", true);
    const before = knowledge();

    const first = pass();
    const after = knowledge();

    expect(first.archived.map((item) => item.id)).toEqual(["build-b", "stale-fact"]);
    const changed = Object.keys(before).filter((path) => before[path] !== after[path]);
    expect(changed.sort()).toEqual([knowledgeFile("build-b"), knowledgeFile("stale-fact")]);
    expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort());

    const second = pass();

    expect(second).toMatchObject({ archived: [], ledger: null, pruned: [] });
    expect(knowledge()).toEqual(after);
    expect(ledgerIds(repo)).toHaveLength(1);
  });
});

describe("decay judges entries only by tasks that read knowledge", () => {
  test("tasks without a context pack never make an entry decay; tasks that built one do", async () => {
    configure(repo, { decayAfterTasks: 2 });
    const used = entry({ created: "2026-01-01", id: "used-fact", text: "Every task here reads this fact." });
    addEntries(repo, STALE, used, KEPT_RULE);
    await finishTask(repo, "First unmeasured task", "src/one.txt", false);
    await finishTask(repo, "Second unmeasured task", "src/two.txt", false);

    expect(pass()).toMatchObject({ archived: [], ledger: null });

    const read = await finishTask(repo, "First measured task", "src/three.txt", true);
    expect(readRecord(read).knowledgeUsed).toContain("used-fact");
    expect(readRecord(read).knowledgeUsed).not.toContain("stale-fact");

    expect(pass()).toMatchObject({ archived: [], ledger: null });
    expect(statuses(repo)).toEqual([
      ["old-rule", "active", null],
      ["stale-fact", "active", null],
      ["used-fact", "active", null],
    ]);

    await finishTask(repo, "Second measured task", "src/four.txt", true);

    expect(pass().archived).toEqual([{ id: "stale-fact", reason: "decay", supersededBy: null }]);
    expect(statuses(repo)).toEqual([
      ["old-rule", "active", null],
      ["stale-fact", "archived", null],
      ["used-fact", "active", null],
    ]);
  });
});

describe("the docs", () => {
  const read = (path: string): string => readFileSync(join(DOCS, path), "utf8");
  const pages = {
    agents: read("AGENTS.md"),
    design: read("docs/design.md"),
    readme: read("README.md"),
    reference: read("docs/reference.md"),
  };

  test("no page says that the pass runs when a task reaches done or a run settles a stage", () => {
    const retired = [
      "when a task reaches `done`",
      "and then runs the whole pass",
      "the task is done and the sleep pass runs",
      "`sleep` holds the sleep report",
      "`sleep.warnings`",
      "it runs after every finished task",
      "at the next `ari done`",
      "the pass at the end of a task",
      "the pass after a finished task",
      "the pass that follows a finished task",
      "a sleep pass that failed",
      "skips the automatic sleep pass",
      "Runs skip the automatic sleep pass",
    ];
    for (const [name, page] of Object.entries(pages)) {
      expect({ name, found: retired.filter((phrase) => page.includes(phrase)) }).toEqual({ found: [], name });
    }
  });

  test("every page says where the pass runs and how decay counts", () => {
    const compaction = {
      agents: "the `pre-compact` hook when it has work of its own",
      design: "from the pre-compaction hook when it has work of its own",
      readme: "before an agent compacts its context when a done task's journal, the byte budget or an exact duplicate",
      reference: "from the `pre-compact` hook when a done task has a journal, the knowledge is over budget or an entry",
    };
    for (const [name, page] of Object.entries(pages)) {
      const told = [
        "never inside `ari done`",
        "`ari memory --sleep`",
        compaction[name as keyof typeof compaction],
        "knowledge.sleepOnStop",
        "done tasks that built a context pack",
      ].filter((phrase) => !page.includes(phrase));
      expect({ missing: told, name }).toEqual({ missing: [], name });
    }
    expect(pages.reference).toContain("The result has no `sleep` key");
  });
});
