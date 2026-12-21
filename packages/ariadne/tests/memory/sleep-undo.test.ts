import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Exit } from "@r5n/cli-core";
import type { KnowledgeEntry } from "../../src/domain/types";
import { sleep } from "../../src/services/sleep";
import { applyProposal } from "../../src/services/sleep-apply";
import { undoSleep } from "../../src/services/sleep-undo";
import { appendJournal, readConfig, readTask, stateDirectory } from "../../src/services/store";
import { ari as spawnAri } from "../helpers/cli";
import { exitFrom } from "../helpers/errors";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { AT, clock } from "../helpers/tasks";
import {
  addEntries,
  ari,
  ariJson,
  doneTask,
  entry,
  ledgerEntry,
  ledgerIds,
  memoryTree,
  seedProposalFixture,
  snapshotTree,
  writeProposal,
} from "./helpers";

const MERGED = "bun-installs-are-fast-and-quick";
const SEALED_DIRECTORY = 0o555;
const OPEN_DIRECTORY = 0o755;

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function knowledgeTree(): Record<string, string> {
  return snapshotTree(join(repo.root, ".ari", "knowledge"));
}

function knowledgeText(id: string): string {
  return repo.read(`.ari/knowledge/${id}.md`);
}

async function refused(run: () => Promise<unknown>): Promise<Exit> {
  try {
    await run();
  } catch (error) {
    return exitFrom(() => {
      throw error;
    });
  }
  throw new Error("Expected the call to fail");
}

async function applyFixture(): Promise<{ task: string; ledger: string }> {
  const task = await seedProposalFixture(repo);
  repo.write(".ari/knowledge/fact-a.md", knowledgeText("fact-a").replaceAll("\n", "\r\n"));
  const file = writeProposal(repo, {
    archive: ["fact-c"],
    merges: [{ entry: { kind: "pattern", text: "Bun installs are fast and quick." }, replace: ["fact-a", "fact-b"] }],
    promotions: [{ entry: { kind: "gotcha", scope: ["src/**"], text: "Notes need a task." }, notes: [1], task }],
  });
  return { ledger: (await applyProposal(repo.root, file, { clock })).ledger, task };
}

function promotedFlags(task: string): boolean[] {
  return readTask(repo.root, task, readConfig(repo.root)).task.record.notes.map((note) => note.promoted);
}

describe("sleep --undo", () => {
  test("gives back every archived file byte for byte, removes what the apply created and reopens its notes", async () => {
    const seeded = await seedProposalFixture(repo);
    repo.write(".ari/knowledge/fact-a.md", knowledgeText("fact-a").replaceAll("\n", "\r\n"));
    const before = knowledgeTree();
    const file = writeProposal(repo, {
      archive: ["fact-c"],
      merges: [{ entry: { kind: "pattern", text: "Bun installs are fast and quick." }, replace: ["fact-a", "fact-b"] }],
      promotions: [
        { entry: { kind: "gotcha", scope: ["src/**"], text: "Notes need a task." }, notes: [1], task: seeded },
      ],
    });
    const applied = await applyProposal(repo.root, file, { clock });
    expect(knowledgeTree()).not.toEqual(before);
    expect(promotedFlags(seeded)).toEqual([false, true]);

    const undone = await undoSleep(repo.root, undefined, { clock });

    expect(knowledgeTree()).toEqual(before);
    expect(existsSync(join(repo.root, ".ari", "knowledge", `${MERGED}.md`))).toBe(false);
    expect(promotedFlags(seeded)).toEqual([false, false]);
    expect(undone).toMatchObject({
      journalsNotRestored: [],
      removed: [{ id: MERGED }, { id: "notes-need-a-task" }],
      restored: [{ id: "fact-a" }, { id: "fact-b" }, { id: "fact-c" }],
      undoes: applied.ledger,
      unpromoted: [{ notes: [1], task: seeded }],
    });
    expect(ledgerEntry(repo, undone.ledger)).toMatchObject({ kind: "undo", undoes: applied.ledger });
    expect((await refused(() => undoSleep(repo.root, undefined))).message).toBe(
      "The sleep ledger has no entry that changed knowledge and is not undone yet",
    );
  });

  test("refuses when a file changed since the entry left it, names the file, and changes nothing", async () => {
    const { ledger } = await applyFixture();
    repo.write(`.ari/knowledge/${MERGED}.md`, `${knowledgeText(MERGED)}A late edit.\n`);
    repo.write(".ari/knowledge/fact-c.md", knowledgeText("fact-c").replace("Stale fact.", "Revived fact."));
    const before = memoryTree(repo);

    const failure = await refused(() => undoSleep(repo.root, ledger));

    expect(failure.message).toBe(
      [
        `Cannot undo sleep entry ${ledger}; 2 file(s) are not as it left them:`,
        "  - .ari/knowledge/fact-c.md changed after sleep archived it",
        `  - .ari/knowledge/${MERGED}.md changed after sleep created it`,
      ].join("\n"),
    );
    expect(failure.hint).toContain("Nothing was changed");
    expect(memoryTree(repo)).toEqual(before);
  });

  test("refuses when an archived file was deleted", async () => {
    const { ledger } = await applyFixture();
    rmSync(join(repo.root, ".ari", "knowledge", "fact-b.md"));
    const before = memoryTree(repo);

    const failure = await refused(() => undoSleep(repo.root, ledger));

    expect(failure.message).toContain("  - .ari/knowledge/fact-b.md is missing");
    expect(memoryTree(repo)).toEqual(before);
    expect(ledgerIds(repo)).toEqual([ledger]);
  });

  test("undoes a pass too, and says that the journals it pruned stay pruned", async () => {
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." }),
    );
    const before = knowledgeTree();
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    appendJournal(await stateDirectory(repo.root), { at: AT, detail: { path: "src/app.txt" }, task, type: "edit" });
    const pass = await sleep(repo.root, { clock });
    expect(pass.archived).toEqual([{ id: "build-b", reason: "duplicate", supersededBy: "build-a" }]);

    const undone = await undoSleep(repo.root, undefined, { clock });

    expect(knowledgeTree()).toEqual(before);
    expect(undone).toMatchObject({ journalsNotRestored: [task], restored: [{ id: "build-b" }], undoes: pass.ledger });
    expect(existsSync(join(repo.root, ".git", "ari", "journal", `${task}.jsonl`))).toBe(false);
  });

  test("defaults to the latest entry that changed knowledge and refuses entries it cannot or need not undo", async () => {
    const { ledger, task } = await applyFixture();
    appendJournal(await stateDirectory(repo.root), { at: AT, detail: { path: "src/app.txt" }, task, type: "edit" });
    const pruning = await sleep(repo.root, { clock });
    expect(pruning.pruned).toEqual([{ events: 1, task }]);
    const empty = pruning.ledger ?? "";

    const undone = await undoSleep(repo.root, undefined, { clock });

    expect(undone.undoes).toBe(ledger);
    const nothing = await refused(() => undoSleep(repo.root, empty));
    expect(nothing.message).toBe(`Sleep entry ${empty} changed no knowledge entry, so there is nothing to undo`);
    expect(nothing.hint).toBe("Journals that sleep pruned cannot be restored");
    expect((await refused(() => undoSleep(repo.root, ledger))).message).toBe(
      `Sleep entry ${ledger} was already undone by ${undone.ledger}`,
    );
    expect((await refused(() => undoSleep(repo.root, undone.ledger))).message).toBe(
      `Ledger entry ${undone.ledger} records an undo itself`,
    );
    const unknown = await refused(() => undoSleep(repo.root, "../../outside"));
    expect(unknown.message).toBe('The sleep ledger has no entry "../../outside"');
    expect(unknown.hint).toContain(ledger);
  });

  test("accepts a file that was already restored by hand", async () => {
    const { ledger } = await applyFixture();
    ari(repo, "memory", "fact-c", "--unarchive");

    const undone = await undoSleep(repo.root, ledger, { clock });

    expect(undone.restored.map((file) => file.id)).toEqual(["fact-a", "fact-b"]);
    expect(knowledgeText("fact-c")).toContain('status: "active"');
  });
});

describe("an apply that stops half way", () => {
  test("is in the ledger before it changes a file, so --undo reverses what it changed", async () => {
    const task = await seedProposalFixture(repo);
    const earlier = (await applyProposal(repo.root, writeProposal(repo, { archive: ["fact-c"] }, "first.json"))).ledger;
    const afterEarlier = knowledgeTree();
    const records = repo.read(`.ari/tasks/${task}.json`);
    const second = writeProposal(
      repo,
      {
        merges: [
          { entry: { kind: "pattern", text: "Bun installs are fast and quick." }, replace: ["fact-a", "fact-b"] },
        ],
        promotions: [{ entry: { kind: "gotcha", scope: ["src/**"], text: "Notes need a task." }, notes: [1], task }],
      },
      "second.json",
    );
    const lock = join(await stateDirectory(repo.root), "locks", `${task}.lock`);
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, `${process.pid}`);

    const stopped = ari(repo, "memory", "--sleep", "--apply", second);
    rmSync(lock);

    expect(stopped.exitCode).toBe(1);
    expect(stopped.stderr).toContain(`Another ari process is still changing task "${task}"`);
    expect(stopped.stderr).toContain("ari memory --sleep --undo");
    const preview = ariJson<{ undoes: string; restored: { id: string }[] }>(
      repo,
      "memory",
      "--sleep",
      "--undo",
      "--dry-run",
    );
    expect(preview.data.undoes).not.toBe(earlier);
    expect(preview.data.restored.map((item) => item.id).sort()).toEqual(["fact-a", "fact-b"]);
    expect(ari(repo, "memory", "--sleep", "--undo").exitCode).toBe(0);
    expect(knowledgeTree()).toEqual(afterEarlier);
    expect(repo.read(`.ari/tasks/${task}.json`)).toBe(records);
    expect(ari(repo, "memory", "--sleep", "--apply", second).exitCode).toBe(0);
  });

  test("chooses its entry ids under the lock that notes take, so no note can take one before it is written", async () => {
    await seedProposalFixture(repo);
    const proposal = writeProposal(repo, {
      merges: [{ entry: { kind: "pattern", text: "Bun installs are fast and quick." }, replace: ["fact-a", "fact-b"] }],
    });
    const before = knowledgeTree();
    const lock = join(await stateDirectory(repo.root), "locks", "knowledge.ids.lock");
    mkdirSync(dirname(lock), { recursive: true });
    writeFileSync(lock, `${process.pid}`);

    const [apply, note] = await Promise.all([
      spawnAri(repo, ["memory", "--sleep", "--apply", proposal]),
      spawnAri(repo, ["note", "--global", "Bun installs are fast and quick."]),
    ]);
    rmSync(lock);

    for (const waited of [apply, note]) {
      expect(waited.exitCode).toBe(1);
      expect(waited.stderr).toContain("Another ari process is still changing the knowledge entry ids");
    }
    expect(ledgerIds(repo)).toEqual([]);
    expect(knowledgeTree()).toEqual(before);
  });
});

describe("a pass that stops half way", () => {
  test("does not offer an undo when it changed no knowledge entry", async () => {
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    const journals = join(await stateDirectory(repo.root), "journal");
    appendJournal(await stateDirectory(repo.root), { at: AT, detail: { path: "src/app.txt" }, task, type: "edit" });
    chmodSync(journals, SEALED_DIRECTORY);

    const stopped = ari(repo, "memory", "--sleep");
    chmodSync(journals, OPEN_DIRECTORY);

    expect(stopped.exitCode).toBe(1);
    expect(stopped.stderr).toContain("stopped half way");
    expect(stopped.stderr).toContain("Run the command again; the journals that were pruned stay pruned");
    expect(stopped.stderr).not.toContain("--undo");
  });
});

describe("ari memory --sleep --undo", () => {
  test("takes the ledger id as its argument and refuses combinations that make no sense", async () => {
    const { ledger } = await applyFixture();

    expect(ari(repo, "memory", "--sleep", ledger).exitCode).toBe(2);
    expect(ari(repo, "memory", "--sleep", "--undo", "--apply", "proposal.json").exitCode).toBe(2);
    expect(ari(repo, "memory", "--sleep", "--undo", "--if-due").exitCode).toBe(2);
    expect(ari(repo, "memory", "--sleep", "--undo", "--force").exitCode).toBe(2);

    const undone = ariJson<{ undoes: string; restored: { id: string }[] }>(repo, "memory", "--sleep", "--undo", ledger);
    expect(undone.exitCode).toBe(0);
    expect(undone.data.undoes).toBe(ledger);
    expect(undone.data.restored.map((file) => file.id)).toEqual(["fact-a", "fact-b", "fact-c"]);
    expect(ari(repo, "memory", "--sleep", "--undo", ledger).stderr).toContain("was already undone");
  });
});

describe("ari memory --sleep --undo --dry-run", () => {
  test("lists what would be restored and removed, and writes nothing", async () => {
    const task = await seedProposalFixture(repo);
    const file = writeProposal(repo, {
      archive: ["fact-c"],
      promotions: [{ entry: { kind: "gotcha", text: "Notes need a task." }, notes: [0], task }],
    });
    expect(ari(repo, "memory", "--sleep", "--apply", file).exitCode).toBe(0);
    const before = memoryTree(repo);

    const preview = ariJson<{
      dryRun: boolean;
      restored: { id: string }[];
      removed: { id: string }[];
      unpromoted: unknown[];
    }>(repo, "memory", "--sleep", "--undo", "--dry-run");

    expect(preview.exitCode).toBe(0);
    expect(preview.data).toMatchObject({
      dryRun: true,
      removed: [{ id: "notes-need-a-task" }],
      restored: [{ id: "fact-c" }],
      unpromoted: [{ notes: [0], task }],
    });
    expect(memoryTree(repo)).toEqual(before);
    expect(ledgerIds(repo)).toHaveLength(1);
    const entries = ariJson<{ entries: KnowledgeEntry[] }>(repo, "memory", "--all").data.entries;
    expect(entries.find((item) => item.id === "fact-c")?.status).toBe("archived");
  });
});

describe("ari memory <id> --unarchive", () => {
  test("gives back the exact bytes that a pass archived", () => {
    const original = knowledgeCopy("2026-02-01").replaceAll("\n", "\r\n");
    addEntries(repo, entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }));
    repo.write(".ari/knowledge/build-b.md", original);
    expect(
      ariJson<{ archived: { id: string; reason: string; supersededBy: string }[] }>(repo, "memory", "--sleep").data
        .archived,
    ).toEqual([{ id: "build-b", reason: "duplicate", supersededBy: "build-a" }]);
    expect(knowledgeText("build-b")).not.toBe(original);

    const restored = ariJson<KnowledgeEntry>(repo, "memory", "build-b", "--unarchive");

    expect(restored.exitCode).toBe(0);
    expect(restored.data).toMatchObject({ id: "build-b", status: "active", supersededBy: null });
    expect(knowledgeText("build-b")).toBe(original);
  });

  test("restores an entry that was archived by hand, and refuses an active or unknown one", () => {
    addEntries(repo, entry({ id: "runner-fact", text: "The runners are macOS machines." }));
    const before = knowledgeText("runner-fact");
    expect(ari(repo, "memory", "runner-fact", "--unarchive").stderr).toContain('"runner-fact" is already active');

    ari(repo, "memory", "runner-fact", "--archive");
    expect(knowledgeText("runner-fact")).not.toBe(before);
    expect(ari(repo, "memory", "runner-fact", "--unarchive").exitCode).toBe(0);

    expect(knowledgeText("runner-fact")).toBe(before);
    expect(ari(repo, "memory", "missing", "--unarchive").stderr).toContain('"missing" does not exist');
  });
});

describe("a note that superseded an entry", () => {
  test("is skipped by a bare --sleep --undo and its --dry-run, and is undone only by its own ledger id", async () => {
    const { ledger: apply } = await applyFixture();
    const rule = knowledgeText("rule");
    const note = ariJson<{ ledger: string; entry: { id: string } }>(
      repo,
      "note",
      "--global",
      "--supersedes",
      "rule",
      "--force",
      "Publish only from the release workflow.",
    );
    expect(note.exitCode, note.stderr).toBe(0);

    const preview = ariJson<{ undoes: string }>(repo, "memory", "--sleep", "--undo", "--dry-run");
    expect(preview.exitCode, preview.stderr).toBe(0);
    expect(preview.data.undoes).toBe(apply);
    const undone = ariJson<{ undoes: string }>(repo, "memory", "--sleep", "--undo");
    expect(undone.data.undoes).toBe(apply);

    for (const dryRun of [[], ["--dry-run"]]) {
      const left = ariJson<{ error: { message: string; hint: string } }>(
        repo,
        "memory",
        "--sleep",
        "--undo",
        ...dryRun,
      );
      expect(left.exitCode).toBe(1);
      expect(left.data.error.message).toBe(
        "The sleep ledger has no entry that changed knowledge and is not undone yet",
      );
      expect(left.data.error.hint).toContain(
        "an 'ari note --supersedes' entry is undone only by the ledger id that the note printed",
      );
    }
    const byId = ariJson<{ undoes: string }>(repo, "memory", "--sleep", "--undo", note.data.ledger);
    expect(byId.data.undoes).toBe(note.data.ledger);
    expect(existsSync(join(repo.root, ".ari", "knowledge", `${note.data.entry.id}.md`))).toBe(false);
    expect(knowledgeText("rule")).toBe(rule);
  });
});

function knowledgeCopy(created: string): string {
  return [
    "---",
    'kind: "fact"',
    "scope: []",
    "sources: []",
    'status: "active"',
    "supersedes: []",
    "supersededBy: null",
    `created: "${created}"`,
    "---",
    "the  build uses bun 1.4.",
    "",
  ].join("\n");
}
