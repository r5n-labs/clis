import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import { sleep } from "../../src/services/sleep";
import { applyProposal } from "../../src/services/sleep-apply";
import { appendJournal, listKnowledge, stateDirectory } from "../../src/services/store";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { AT, clock } from "../helpers/tasks";
import { addEntries, doneTask, entry, ledgerEntry, ledgerIds, seedProposalFixture, writeProposal } from "./helpers";

const FIRST_ID = "20261129T100000000Z";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function knowledgeBytes(id: string): Buffer {
  return readFileSync(join(repo.root, ".ari", "knowledge", `${id}.md`));
}

describe("the sleep ledger", () => {
  test("a pass records what it pruned and archived, with the original bytes and the hash of the result", async () => {
    const original = [
      "---",
      'kind: "fact"',
      "scope: []",
      "sources: []",
      'status: "active"',
      "supersedes: []",
      "supersededBy: null",
      'created: "2026-02-01"',
      "---",
      "the  build uses bun 1.4.",
      "",
    ].join("\r\n");
    addEntries(repo, entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }));
    repo.write(".ari/knowledge/build-b.md", original);
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    appendJournal(await stateDirectory(repo.root), { at: AT, detail: { path: "src/app.txt" }, task, type: "edit" });

    const report = await sleep(repo.root, { clock });

    expect(report.ledger).toBe(FIRST_ID);
    expect(ledgerIds(repo)).toEqual([FIRST_ID]);
    expect(ledgerEntry(repo, FIRST_ID)).toEqual({
      archived: [
        {
          id: "build-b",
          original: { content: original, encoding: "utf8", sha256: sha256Hex(original) },
          reason: "duplicate",
          sha256: sha256Hex(knowledgeBytes("build-b")),
          supersededBy: "build-a",
        },
      ],
      at: AT,
      created: [],
      forced: false,
      id: FIRST_ID,
      kind: "pass",
      promoted: [],
      proposal: null,
      pruned: report.pruned,
      reason: null,
      version: 1,
    });
    expect(report.pruned).toEqual([{ events: expect.any(Number), task }]);
  });

  test("two entries written at the same instant get different ids and keep their order", async () => {
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    const state = await stateDirectory(repo.root);
    appendJournal(state, { at: AT, detail: { path: "src/app.txt" }, task, type: "edit" });
    const first = await sleep(repo.root, { clock });
    appendJournal(state, { at: AT, detail: { path: "src/app.txt" }, task, type: "edit" });
    const second = await sleep(repo.root, { clock });

    expect([first.ledger, second.ledger]).toEqual([FIRST_ID, `${FIRST_ID}-2`]);
    expect(ledgerIds(repo)).toEqual([FIRST_ID, `${FIRST_ID}-2`]);
  });

  test("an apply records the proposal's hash, its reason, and a hash of every file it wrote or archived", async () => {
    const task = await seedProposalFixture(repo);
    const original = knowledgeBytes("fact-a");
    const file = writeProposal(repo, {
      archive: ["fact-c"],
      merges: [{ entry: { kind: "pattern", text: "Bun installs are fast and quick." }, replace: ["fact-a", "fact-b"] }],
      promotions: [{ entry: { kind: "gotcha", scope: ["src/**"], text: "Notes need a task." }, notes: [1], task }],
      reason: "Two tasks read the same install fact twice",
    });

    const applied = await applyProposal(repo.root, file, { clock });

    const written = ledgerEntry(repo, applied.ledger);
    expect(written).toMatchObject({
      forced: false,
      kind: "apply",
      promoted: [{ notes: [1], task }],
      proposal: { sha256: sha256Hex(readFileSync(file)) },
      pruned: [],
      reason: "Two tasks read the same install fact twice",
    });
    expect(written.created).toEqual([
      {
        id: "bun-installs-are-fast-and-quick",
        kind: "pattern",
        notes: [],
        origin: "merge",
        replaces: ["fact-a", "fact-b"],
        sha256: sha256Hex(knowledgeBytes("bun-installs-are-fast-and-quick")),
        task: null,
      },
      {
        id: "notes-need-a-task",
        kind: "gotcha",
        notes: [1],
        origin: "promotion",
        replaces: [],
        sha256: sha256Hex(knowledgeBytes("notes-need-a-task")),
        task,
      },
    ]);
    expect(written.archived).toEqual(
      ["fact-a", "fact-b", "fact-c"].map((id) => ({
        id,
        original: expect.objectContaining({ encoding: "utf8" }),
        reason: id === "fact-c" ? "proposal" : "merge",
        sha256: sha256Hex(knowledgeBytes(id)),
        supersededBy: id === "fact-c" ? null : "bun-installs-are-fast-and-quick",
      })),
    );
    expect((written.archived as { original: { sha256: string } }[])[0]?.original.sha256).toBe(sha256Hex(original));
    expect(listKnowledge(repo.root).filter((item) => item.status === "archived")).toHaveLength(3);
  });
});
