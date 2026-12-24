import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type SleepReport, sleep } from "../../src/services/sleep";
import type { AppliedProposal } from "../../src/services/sleep-apply";
import { undoSleep } from "../../src/services/sleep-undo";
import { appendJournal, stateDirectory } from "../../src/services/store";
import { ari as runAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { AT, clock } from "../helpers/tasks";
import {
  activeTask,
  addEntries,
  ari,
  ariJson,
  basicTask,
  configure,
  doneTask,
  entry,
  ledgerIds,
  rejected,
  seedProposalFixture,
  statuses,
  writeProposal,
} from "./helpers";

type Undone = { undoes: string; restored: { id: string }[] };
type UndoPreview = Undone & { dryRun: true };

const LEDGER_ID = /^\d{8}T\d{9}Z$/;
const FIRST_ID = "20261129T100000000Z";
const SLEEP_LEDGER_KEEP = 200;
const QUIET_PASSES = 3;
const PRUNING_PASSES = 205;
const OLD_DAY = "20261128T";
const LATER_DAY = "20261130T";
const OLD_DIGITS = 9;
const BEFORE_FIRST = "2026-11-29T09:59:59.000Z";
const AFTER_FILLERS = "2026-12-01T00:00:00.000Z";
const NO_LEDGER_LINE = "Ledger entry: none, nothing changed";
const DELETE_WARNING = "ari could not delete the old sleep ledger entry";
const NOTHING_TO_UNDO = "The sleep ledger has no entry that changed knowledge and is not undone yet";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function tick(pass: number): () => string {
  const at = new Date(Date.parse(AT) + pass).toISOString();
  return () => at;
}

function oldId(index: number, day = OLD_DAY): string {
  return `${day}${String(index).padStart(OLD_DIGITS, "0")}Z`;
}

function journalOf(state: string, task: string): void {
  appendJournal(state, { at: AT, detail: { path: "src/app.txt" }, task, type: "edit" });
}

async function ledgerDirectory(): Promise<string> {
  const directory = join(await stateDirectory(repo.root), "sleep");
  mkdirSync(directory, { recursive: true });
  return directory;
}

function oldPass(index: number, day = OLD_DAY): string {
  const id = oldId(index, day);
  const at = `2026-11-28T00:00:00.${String(index).padStart(3, "0")}Z`;
  const body = { archived: [], created: [], forced: false, kind: "pass", promoted: [], proposal: null, pruned: [] };
  return JSON.stringify({ ...body, at, id, reason: null, version: 1 });
}

async function oldPasses(count: number, day = OLD_DAY): Promise<string> {
  const directory = await ledgerDirectory();
  for (let index = 0; index < count; index++) {
    writeFileSync(join(directory, `${oldId(index, day)}.json`), oldPass(index, day));
  }
  return directory;
}

async function stuckOldestOf(count: number): Promise<string> {
  const directory = await oldPasses(count);
  const stuck = join(directory, `${oldId(0)}.json`);
  rmSync(stuck);
  mkdirSync(stuck);
  writeFileSync(join(stuck, "held"), "held\n");
  return stuck;
}

async function archivedDuplicate(): Promise<SleepReport> {
  addEntries(
    repo,
    entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
    entry({ created: "2026-02-01", id: "build-b", text: "THE BUILD uses  Bun 1.4." }),
  );
  const task = await doneTask(repo, "Ship it", "src/done.txt");
  journalOf(await stateDirectory(repo.root), task);
  const pass = await sleep(repo.root, { clock });
  expect(pass.archived).toEqual([{ id: "build-b", reason: "duplicate", supersededBy: "build-a" }]);
  expect(pass.ledger).toBe(FIRST_ID);
  return pass;
}

describe("a sleep pass that changes nothing", () => {
  test("writes no ledger entry, so the review's three quiet passes leave the ledger empty", async () => {
    const reports = [];
    for (let pass = 0; pass < QUIET_PASSES; pass++) reports.push(await sleep(repo.root, { clock: tick(pass) }));

    expect(reports.map((report) => report.ledger)).toEqual([null, null, null]);
    expect(ledgerIds(repo)).toEqual([]);

    const json = ariJson<SleepReport>(repo, "memory", "--sleep");
    expect(json.exitCode).toBe(0);
    expect(json.data).toEqual({
      activeBytes: 0,
      archived: [],
      candidates: { clusters: [], decisions: [], notes: [] },
      ledger: null,
      maxBytes: 60000,
      pruned: [],
    });
    const text = ari(repo, "memory", "--sleep");
    expect(text.exitCode).toBe(0);
    expect(text.stdout).toContain(NO_LEDGER_LINE);
    expect(ledgerIds(repo)).toEqual([]);
  });

  test("still writes one entry when it prunes a journal", async () => {
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    journalOf(await stateDirectory(repo.root), task);

    const report = await sleep(repo.root, { clock });

    expect(report.pruned).toEqual([{ events: 1, task }]);
    expect(report.ledger).toBe(FIRST_ID);
    expect(ledgerIds(repo)).toEqual([FIRST_ID]);
    expect(report).not.toHaveProperty("warnings");
  });
});

describe("the retention of the sleep ledger", () => {
  test("205 passes that each prune a journal leave the newest 200 entries", async () => {
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    const state = await stateDirectory(repo.root);
    const ids: string[] = [];
    for (let pass = 0; pass < PRUNING_PASSES; pass++) {
      journalOf(state, task);
      const report = await sleep(repo.root, { clock: tick(pass) });
      expect(report.pruned).toEqual([{ events: 1, task }]);
      expect(report.warnings).toBeUndefined();
      ids.push(report.ledger ?? "");
    }

    expect(ids.every((id) => LEDGER_ID.test(id))).toBe(true);
    expect(ledgerIds(repo)).toHaveLength(SLEEP_LEDGER_KEEP);
    expect(ledgerIds(repo)).toEqual(ids.slice(-SLEEP_LEDGER_KEEP));
  });

  test("undo still takes back the latest change, and an entry that retention removed is gone", async () => {
    await oldPasses(SLEEP_LEDGER_KEEP);
    await archivedDuplicate();
    expect(ledgerIds(repo)).toHaveLength(SLEEP_LEDGER_KEEP);
    expect(ledgerIds(repo)).not.toContain(oldId(0));

    const undone = ariJson<Undone>(repo, "memory", "--sleep", "--undo");

    expect(undone.exitCode).toBe(0);
    expect(undone.data).toMatchObject({ restored: [{ id: "build-b" }], undoes: FIRST_ID });
    expect(ledgerIds(repo)).toHaveLength(SLEEP_LEDGER_KEEP);
    expect(ledgerIds(repo)).toContain(FIRST_ID);
    expect(ledgerIds(repo)).not.toContain(oldId(1));
    expect(await rejected(() => undoSleep(repo.root, oldId(0)))).toBe(`The sleep ledger has no entry "${oldId(0)}"`);
  });

  test("an undo whose clock reads earlier than its target still sorts after it, so retention keeps it as long", async () => {
    await archivedDuplicate();
    await oldPasses(SLEEP_LEDGER_KEEP - 2, LATER_DAY);
    const newestFiller = oldId(SLEEP_LEDGER_KEEP - 3, LATER_DAY);

    const undone = await undoSleep(repo.root, undefined, { clock: () => BEFORE_FIRST });

    expect(undone).toMatchObject({ restored: [{ id: "build-b" }], undoes: FIRST_ID });
    expect(undone.ledger).toBe(`${newestFiller}-2`);
    expect(ledgerIds(repo).at(-1)).toBe(undone.ledger);

    rmSync(join(repo.root, ".ari", "knowledge", "build-a.md"));
    const task = await doneTask(repo, "Ship it again", "src/again.txt");
    journalOf(await stateDirectory(repo.root), task);
    const later = await sleep(repo.root, { clock: () => AFTER_FILLERS });
    expect(later).toMatchObject({ archived: [], pruned: [{ events: 1, task }] });
    expect(ledgerIds(repo)).toHaveLength(SLEEP_LEDGER_KEEP);
    expect(ledgerIds(repo)).not.toContain(FIRST_ID);
    expect(ledgerIds(repo)).toContain(undone.ledger);

    const again = ariJson<Undone>(repo, "memory", "--sleep", "--undo");
    expect(again.exitCode).toBe(1);
    expect(again.stderr + JSON.stringify(again.data)).toContain(NOTHING_TO_UNDO);
  });

  test("an entry that is gone by the time it is read is skipped, as a concurrent retention leaves it", async () => {
    await archivedDuplicate();
    const directory = await ledgerDirectory();
    symlinkSync(join(directory, "deleted-meanwhile"), join(directory, `${oldId(0)}.json`));

    const preview = ariJson<UndoPreview>(repo, "memory", "--sleep", "--undo", "--dry-run");

    expect(preview.exitCode).toBe(0);
    expect(preview.data).toMatchObject({ dryRun: true, restored: [{ id: "build-b" }], undoes: FIRST_ID });
  });

  test("an apply keeps the newest 200 entries too and prints a deletion it could not make", async () => {
    await seedProposalFixture(repo);
    const stuck = await stuckOldestOf(SLEEP_LEDGER_KEEP + 1);
    const before = ledgerIds(repo);
    const file = writeProposal(repo, { archive: ["fact-c"], merges: [], promotions: [], reason: "Nobody reads it" });

    const applied = ariJson<AppliedProposal>(repo, "memory", "--sleep", "--apply", file);

    expect(applied.exitCode).toBe(0);
    expect(applied.data.archived).toEqual([{ id: "fact-c", supersededBy: null }]);
    expect(applied.data.warnings).toEqual([expect.stringContaining(DELETE_WARNING)]);
    expect(applied.data.warnings?.[0]).toContain(`${oldId(0)}.json`);
    expect(applied.stderr).toContain(applied.data.warnings?.[0] ?? DELETE_WARNING);
    expect(existsSync(stuck)).toBe(true);
    expect(ledgerIds(repo)).toEqual([oldId(0), ...[...before, applied.data.ledger].slice(-SLEEP_LEDGER_KEEP)]);
  });

  test("the stop hook passes on a deletion that retention could not make", async () => {
    configure(repo, { sleepOnStop: true });
    const stuck = await stuckOldestOf(SLEEP_LEDGER_KEEP + 1);
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    journalOf(await stateDirectory(repo.root), task);

    const stopped = await runAri(repo, ["hook", "claude", "stop"], { stdin: JSON.stringify({ cwd: repo.root }) });

    expect(stopped).toMatchObject({ exitCode: 0, stdout: "" });
    expect(stopped.stderr).toContain(DELETE_WARNING);
    expect(stopped.stderr).toContain(`${oldId(0)}.json`);
    expect(existsSync(stuck)).toBe(true);
    expect(existsSync(join(await stateDirectory(repo.root), "journal", `${task}.jsonl`))).toBe(false);
    expect(ledgerIds(repo)).toHaveLength(SLEEP_LEDGER_KEEP + 1);
  });

  test("ari done leaves the ledger and its retention alone, because it runs no sleep pass", async () => {
    const stuck = await stuckOldestOf(SLEEP_LEDGER_KEEP + 1);
    addEntries(
      repo,
      entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
      entry({ created: "2026-02-01", id: "build-b", text: "THE BUILD uses  Bun 1.4." }),
    );
    const id = await activeTask(repo, basicTask("Ship it"));
    repo.write("src/done.txt", "done\n");
    const before = ledgerIds(repo);

    const text = ari(repo, "done");
    expect(text.exitCode).toBe(0);
    expect(text.stderr).not.toContain(DELETE_WARNING);
    expect(existsSync(stuck)).toBe(true);
    expect(ledgerIds(repo)).toEqual(before);
    expect(statuses(repo)).toContainEqual(["build-b", "active", null]);
    expect(JSON.parse(repo.read(`.ari/tasks/${id}.json`)).status).toBe("done");
  });

  test("an old entry that cannot be deleted is a warning, never a failure", async () => {
    const stuck = await stuckOldestOf(SLEEP_LEDGER_KEEP + 1);
    const directory = await ledgerDirectory();
    const task = await doneTask(repo, "Ship it", "src/done.txt");
    journalOf(await stateDirectory(repo.root), task);

    const result = ariJson<SleepReport>(repo, "memory", "--sleep");

    expect(result.exitCode).toBe(0);
    expect(result.data.pruned).toEqual([{ events: 1, task }]);
    expect(result.data.ledger).toMatch(LEDGER_ID);
    expect(result.data.warnings).toEqual([expect.stringContaining(DELETE_WARNING)]);
    expect(result.data.warnings?.[0]).toContain(`${oldId(0)}.json`);
    expect(result.stderr).toContain(DELETE_WARNING);
    expect(existsSync(stuck)).toBe(true);
    expect(existsSync(join(directory, `${oldId(1)}.json`))).toBe(false);
    expect(existsSync(join(directory, `${oldId(2)}.json`))).toBe(true);
    expect(ledgerIds(repo)).toHaveLength(SLEEP_LEDGER_KEEP + 1);
    expect(ledgerIds(repo)).toContain(result.data.ledger ?? "");
    expect(existsSync(join(await stateDirectory(repo.root), "journal", `${task}.jsonl`))).toBe(false);
  });
});
