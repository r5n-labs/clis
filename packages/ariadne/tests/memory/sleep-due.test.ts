import { describe, expect, test } from "bun:test";
import { readSleepFacts } from "../../src/services/sleep";
import { type SleepFacts, sleepDue } from "../../src/services/sleep-due";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { addEntries, ari, ariJson, configure, doneTask, entry, ledgerIds, recordContextIds } from "./helpers";

type DueDocument = { due: { due: boolean; reasons: string[] }; sleep: { pruned: unknown[] } | null };

const QUIET: SleepFacts = {
  activeBytes: 100,
  clusters: 0,
  decisions: 0,
  journaled: [],
  maxBytes: 100,
  notes: 0,
  stale: 0,
};

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

describe("sleepDue", () => {
  test("is not due while nothing is pending and the knowledge fits its budget exactly", () => {
    expect(sleepDue(QUIET)).toEqual({
      activeBytes: 100,
      candidates: { clusters: 0, decisions: 0, notes: 0 },
      due: false,
      journaled: [],
      maxBytes: 100,
      reasons: [],
      stale: 0,
    });
  });

  test.each<[string, Partial<SleepFacts>, string[]]>([
    ["a done task still has a journal", { journaled: ["ship-it"] }, ["journals"]],
    ["the active knowledge is over its budget", { activeBytes: 101 }, ["budget"]],
    ["an entry waits to be archived as a duplicate or by decay", { stale: 1 }, ["stale"]],
    ["a merge cluster waits", { clusters: 1 }, ["candidates"]],
    ["a note waits for promotion", { notes: 2 }, ["candidates"]],
    ["two decisions overlap", { decisions: 1 }, ["candidates"]],
    [
      "everything is pending",
      { activeBytes: 200, journaled: ["a"], notes: 1, stale: 2 },
      ["journals", "budget", "stale", "candidates"],
    ],
  ])("is due when %s", (_name, change, reasons) => {
    expect(sleepDue({ ...QUIET, ...change })).toMatchObject({ due: true, reasons });
  });
});

describe("readSleepFacts", () => {
  test("counts journals of done tasks, active bytes and candidates, and can skip the expensive candidates", async () => {
    configure(repo, { maxBytes: 60, maxEntryBytes: 40 });
    addEntries(
      repo,
      entry({ id: "fact-a", text: "Bun installs are fast." }),
      entry({ id: "fact-b", text: "Bun installs are quick." }),
      entry({ id: "old-fact", status: "archived", text: "An archived fact does not count." }),
    );
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    await recordContextIds(repo, task, ["fact-a"]);

    expect(await readSleepFacts(repo.root)).toEqual({
      activeBytes: 45,
      clusters: 1,
      decisions: 0,
      journaled: [task],
      maxBytes: 60,
      notes: 0,
      stale: 0,
    });
    expect(await readSleepFacts(repo.root, { candidates: false })).toMatchObject({ clusters: 0, journaled: [task] });
  });
});

describe("ari memory --sleep --if-due", () => {
  test("says that nothing is due, exits 0 and writes no ledger entry", () => {
    const run = ari(repo, "memory", "--sleep", "--if-due");

    expect(run.exitCode).toBe(0);
    expect(run.stdout).toBe(
      "Sleep is not due: no journals of done tasks, 0 of 60000 bytes of active knowledge, no stale entries, no candidates\n",
    );
    expect(ledgerIds(repo)).toEqual([]);
    const document = ariJson<DueDocument>(repo, "memory", "--sleep", "--if-due");
    expect(document.data).toMatchObject({ due: { due: false, reasons: [] }, sleep: null });
  });

  test("runs the pass when a done task still has a journal, and previews it with --dry-run", async () => {
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    await recordContextIds(repo, task, ["late-entry"]);

    const preview = ariJson<DueDocument>(repo, "memory", "--sleep", "--if-due", "--dry-run");
    expect(preview.data.due).toMatchObject({ due: true, reasons: ["journals"] });
    expect(preview.data.sleep?.pruned).toEqual([{ events: expect.any(Number), task }]);
    expect(ledgerIds(repo)).toEqual([]);

    const run = ariJson<DueDocument>(repo, "memory", "--sleep", "--if-due");

    expect(run.data.sleep?.pruned).toEqual([{ events: expect.any(Number), task }]);
    expect(ledgerIds(repo)).toHaveLength(1);
    expect(ariJson<DueDocument>(repo, "memory", "--sleep", "--if-due").data.sleep).toBeNull();
  });

  test("cannot be combined with --apply", () => {
    expect(ari(repo, "memory", "--sleep", "--if-due", "--apply", "proposal.json").exitCode).toBe(2);
  });
});
