import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { KnowledgeEntry } from "../../src/domain/types";
import { type SleepReport, sleep } from "../../src/services/sleep";
import { applyProposal } from "../../src/services/sleep-apply";
import { appendJournal, listKnowledge, readConfig, readTask, stateDirectory } from "../../src/services/store";
import { addNote } from "../../src/services/workflow";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { AT, clock } from "../helpers/tasks";
import {
  activeTask,
  addEntries,
  ari,
  ariJson,
  basicTask,
  configure,
  doneReadingTask,
  doneTask,
  entry,
  finishActive,
  recordContextIds,
  rejected,
  seedProposalFixture,
  statuses,
  writeProposal,
} from "./helpers";

const LEDGER_ID = /^\d{8}T\d{9}Z$/;
const SEALED_DIRECTORY = 0o555;
const OPEN_DIRECTORY = 0o755;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

describe("sleep: deterministic pass", () => {
  test("prunes a done task's journal into its record without losing earlier counts", async () => {
    const id = await doneTask(repo, "Ship it", "src/done.txt");
    const before = readTask(repo.root, id, readConfig(repo.root)).task.record.journalStats;
    expect(before).toEqual({ done: 1, failedAttempts: 0, foldedDigest: expect.any(Number) });
    const state = await stateDirectory(repo.root);
    await recordContextIds(repo, id, ["late-entry"]);
    appendJournal(state, { at: AT, detail: { path: "src/app.txt" }, task: id, type: "edit" });

    const report = await sleep(repo.root);

    expect(report.pruned).toEqual([{ events: 2, task: id }]);
    const record = readTask(repo.root, id, readConfig(repo.root)).task.record;
    expect(record.journalStats).toEqual({
      context: 1,
      done: 1,
      edit: 1,
      failedAttempts: 0,
      foldedDigest: expect.any(Number),
    });
    expect(record.journalStats?.foldedDigest).not.toBe(before?.foldedDigest);
    expect(record.knowledgeUsed).toEqual(["late-entry"]);
    expect(existsSync(join(state, "journal", `${id}.jsonl`))).toBe(false);
  });

  test("archives the newer of two same-kind duplicates but leaves constraints for judgement", async () => {
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-pattern", kind: "pattern", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-01-01", id: "rule-a", kind: "constraint", text: "Never publish by hand." }),
      entry({ created: "2026-02-01", id: "rule-b", kind: "constraint", text: "Never publish by hand!" }),
    );

    const report = await sleep(repo.root);

    expect(report.archived).toEqual([{ id: "build-b", reason: "duplicate", supersededBy: "build-a" }]);
    expect(statuses(repo)).toEqual([
      ["build-a", "active", null],
      ["build-b", "archived", "build-a"],
      ["build-pattern", "active", null],
      ["rule-a", "active", null],
      ["rule-b", "active", null],
    ]);
    expect(report.candidates.clusters).toEqual([
      { ids: ["build-a", "build-pattern"], similarity: 1 },
      { ids: ["rule-a", "rule-b"], similarity: 0.955 },
    ]);
  });

  test("decays unused facts older than the last done tasks only once enough tasks are done", async () => {
    configure(repo, { decayAfterTasks: 2 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "stale-fact", text: "Old trivia nobody reads." }),
      entry({ created: "2026-01-01", id: "used-fact", text: "Useful trivia." }),
      entry({ created: "2026-01-01", id: "old-rule", kind: "constraint", text: "Keep the old rule." }),
      entry({ created: AT.slice(0, 10), id: "fresh-fact", text: "Fresh trivia." }),
    );
    await doneTask(repo, "First task", "src/one.txt", ["used-fact"]);
    expect((await sleep(repo.root)).archived).toEqual([]);

    await doneReadingTask(repo, "Second task", "src/two.txt");
    const report = await sleep(repo.root);

    expect(report.archived).toEqual([{ id: "stale-fact", reason: "decay", supersededBy: null }]);
  });

  test("credits the uses of an archived duplicate to the entry that replaced it", async () => {
    configure(repo, { decayAfterTasks: 1 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." }),
    );
    await doneTask(repo, "Use the newer copy", "src/one.txt", ["build-b"]);

    expect((await sleep(repo.root)).archived).toEqual([
      { id: "build-b", reason: "duplicate", supersededBy: "build-a" },
    ]);
    expect((await sleep(repo.root)).archived).toEqual([]);
  });

  test("archives the least used, then oldest, entries until the budget holds", async () => {
    configure(repo, { maxBytes: 60, maxEntryBytes: 40 });
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "kept-rule", kind: "decision", text: "Decide with the whole team." }),
      entry({ created: "2026-01-01", id: "used-fact", text: "Bun runs every script here." }),
      entry({ created: "2026-01-02", id: "older-fact", text: "Lefthook formats staged files." }),
      entry({ created: "2026-01-03", id: "newer-fact", text: "Releases run on macOS runners." }),
    );
    await doneTask(repo, "Use a fact", "src/done.txt", ["used-fact"]);

    const report = await sleep(repo.root);

    expect(report.archived.map((item) => [item.id, item.reason])).toEqual([
      ["older-fact", "budget"],
      ["newer-fact", "budget"],
    ]);
    expect(report.activeBytes).toBeLessThanOrEqual(60);
  });

  test("reports unpromoted notes of done tasks and decisions with overlapping scopes", async () => {
    addEntries(
      repo,
      entry({ id: "app-decision", kind: "decision", scope: ["src/app/**"], text: "The app keeps one entry point." }),
      entry({
        id: "docs-decision",
        kind: "decision",
        scope: ["docs/**"],
        text: "Docs are written in British English.",
      }),
      entry({ id: "src-decision", kind: "decision", scope: ["src/**"], text: "Sources stay ASCII only." }),
    );
    const id = await activeTask(repo, basicTask("Take notes"));
    await addNote(repo.root, "The fixture needs a real repository", { clock });
    repo.write("src/done.txt", "done\n");
    await finishActive(repo);

    const { candidates } = await sleep(repo.root);

    expect(candidates.notes).toEqual([{ at: AT, note: 0, task: id, text: "The fixture needs a real repository" }]);
    expect(candidates.decisions).toEqual([{ ids: ["app-decision", "src-decision"] }]);
  });
});

describe("sleep --apply", () => {
  let task: string;
  let proposalPath: string;

  beforeEach(async () => {
    task = await seedProposalFixture(repo);
    proposalPath = join(repo.parent, "proposal.json");
  });

  function propose(proposal: unknown): void {
    writeProposal(repo, proposal);
  }

  test("merges, promotes and archives in one validated step", async () => {
    propose({
      archive: ["fact-c"],
      merges: [{ entry: { kind: "pattern", text: "Bun installs are fast and quick." }, replace: ["fact-a", "fact-b"] }],
      promotions: [{ entry: { kind: "gotcha", scope: ["src/**"], text: "Notes need a task." }, notes: [1], task }],
    });

    const applied = await applyProposal(repo.root, proposalPath, { clock });

    expect(applied.created).toEqual([
      { id: "bun-installs-are-fast-and-quick", kind: "pattern", origin: "merge" },
      { id: "notes-need-a-task", kind: "gotcha", origin: "promotion" },
    ]);
    const entries = new Map(listKnowledge(repo.root).map((item) => [item.id, item]));
    expect(entries.get("bun-installs-are-fast-and-quick")).toMatchObject({
      created: AT.slice(0, 10),
      sources: ["one", "two"],
      supersedes: ["fact-a", "fact-b"],
    } satisfies Partial<KnowledgeEntry>);
    expect(entries.get("notes-need-a-task")).toMatchObject({ scope: ["src/**"], sources: [task] });
    expect(statuses(repo).filter(([, status]) => status === "archived")).toEqual([
      ["fact-a", "archived", "bun-installs-are-fast-and-quick"],
      ["fact-b", "archived", "bun-installs-are-fast-and-quick"],
      ["fact-c", "archived", null],
    ]);
    const notes = readTask(repo.root, task, readConfig(repo.root)).task.record.notes;
    expect(notes.map((note) => note.promoted)).toEqual([false, true]);
  });

  test("writes nothing when any part of the proposal is invalid, and needs --force for constraints", async () => {
    propose({
      archive: ["rule", "fact-a"],
      merges: [{ entry: { kind: "fact", text: "Merged." }, replace: ["fact-a", "missing"] }],
      promotions: [{ entry: { kind: "fact", text: "Promoted." }, notes: [5], task }],
    });
    const before = listKnowledge(repo.root);

    const message = await rejected(() => applyProposal(repo.root, proposalPath, { clock }));

    expect(message).toBe(
      [
        "The sleep proposal has 4 problem(s):",
        '  - merges[0].replace[1] names the unknown entry "missing"',
        '  - archive[0] retires the constraint "rule"; pass --force to retire constraint entries',
        '  - archive[1] names "fact-a", which merges[0].replace[0] already retires',
        `  - promotions[0].notes names note 5, but "${task}" has none`,
      ].join("\n"),
    );
    expect(listKnowledge(repo.root)).toEqual(before);

    propose({ archive: ["rule"] });
    await applyProposal(repo.root, proposalPath, { clock, force: true });
    expect(statuses(repo).find(([id]) => id === "rule")).toEqual(["rule", "archived", null]);
  });

  test("validates the shape and size of proposed entries", async () => {
    propose({ merges: [{ entry: { kind: "rumour", text: "x" }, replace: ["fact-a"] }] });
    expect(await rejected(() => applyProposal(repo.root, proposalPath))).toBe(
      "Invalid sleep proposal: merges[0].entry.kind must be one of fact, decision, constraint, pattern, gotcha",
    );
    propose({ archive: ["fact-a"], extra: true });
    expect(await rejected(() => applyProposal(repo.root, proposalPath))).toContain('unknown key "extra"');
  });
});

describe("a journal that outlived its fold", () => {
  test("is not counted twice when ari done stopped before it could delete the journal", async () => {
    const id = await activeTask(repo, basicTask("Fold the journal once"));
    repo.write("src/done.txt", "done\n");
    expect(ari(repo, "check").exitCode).toBe(0);
    const journals = join(await stateDirectory(repo.root), "journal");
    chmodSync(journals, SEALED_DIRECTORY);
    const done = ari(repo, "done");
    chmodSync(journals, OPEN_DIRECTORY);
    const folded = readTask(repo.root, id, readConfig(repo.root)).task.record.journalStats;
    expect([done.exitCode, existsSync(join(journals, `${id}.jsonl`))]).toEqual([1, true]);

    const pass = ariJson<SleepReport>(repo, "memory", "--sleep");

    expect(pass.data.pruned).toEqual([{ events: 2, task: id }]);
    expect(readTask(repo.root, id, readConfig(repo.root)).task.record.journalStats).toEqual(folded);
    expect(existsSync(join(journals, `${id}.jsonl`))).toBe(false);
  });
});

describe("the last stage and the sleep pass", () => {
  test("ari done runs no pass, so knowledge the pass cannot read neither warns nor stops it", async () => {
    const id = await activeTask(repo, basicTask("Finish despite memory"));
    repo.write("src/done.txt", "done\n");
    repo.write(".ari/knowledge/broken-entry.md", "<<<<<<< ours\n");

    const done = ariJson<{ outcome: string; sleep?: unknown; task: string }>(repo, "done");

    expect(done.exitCode).toBe(0);
    expect(done.data).toMatchObject({ outcome: "done", task: id });
    expect(Object.keys(done.data)).not.toContain("sleep");
    expect(done.stderr).not.toContain("sleep pass");
    expect(repo.read(".ari/knowledge/broken-entry.md")).toBe("<<<<<<< ours\n");
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`))).toMatchObject({ status: "done" });
  });
});

describe("ari memory --sleep", () => {
  test("reports the pass as JSON and rejects --force without --apply", async () => {
    const { data, exitCode } = ariJson<SleepReport>(repo, "memory", "--sleep");
    expect(exitCode).toBe(0);
    expect(data).toEqual({
      activeBytes: 0,
      archived: [],
      candidates: { clusters: [], decisions: [], notes: [] },
      ledger: null,
      maxBytes: 60000,
      pruned: [],
    });
    const id = await doneTask(repo, "Ship it", "src/done.txt");
    await recordContextIds(repo, id, ["late-entry"]);
    const pruning = ariJson<SleepReport>(repo, "memory", "--sleep");
    expect(pruning.exitCode).toBe(0);
    expect(pruning.data).toEqual({
      activeBytes: 0,
      archived: [],
      candidates: { clusters: [], decisions: [], notes: [] },
      ledger: expect.stringMatching(LEDGER_ID),
      maxBytes: 60000,
      pruned: [{ events: 1, task: id }],
    });

    expect(ari(repo, "memory", "--sleep", "--force").exitCode).toBe(2);
    const missing = ari(repo, "memory", "--sleep", "--apply", "missing.json");
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain("missing.json does not exist");
  });
});
