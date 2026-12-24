import { describe, expect, test } from "bun:test";
import { readSleepFacts } from "../../src/services/sleep";
import { ari as ariAsync } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { addEntries, ari, ariJson, configure, doneReadingTask, doneTask, entry, ledgerIds, statuses } from "./helpers";

type Archived = { id: string; reason: string; supersededBy: string | null };
type Due = { due: boolean; reasons: string[]; stale: number; journaled: string[] };
type DueDocument = { due: Due; sleep: { archived: Archived[] } | null };
type Check = { name: string; status: string; detail: string; hint: string | null };

const ORIGINAL = entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." });
const COPY = entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." });
const STALE = entry({ created: "2026-01-01", id: "stale-fact", text: "Old trivia nobody reads." });
const RULE = entry({ created: "2026-01-01", id: "old-rule", kind: "constraint", text: "Keep the old rule." });
const ARCHIVED: Archived[] = [
  { id: "build-b", reason: "duplicate", supersededBy: "build-a" },
  { id: "stale-fact", reason: "decay", supersededBy: null },
];

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

async function staleRepository(): Promise<void> {
  configure(repo, { decayAfterTasks: 2, sleepOnStop: true });
  addEntries(repo, ORIGINAL, COPY, STALE, RULE);
  await doneTask(repo, "First task", "src/one.txt", ["build-a"]);
  await doneReadingTask(repo, "Second task", "src/two.txt");
  await doneTask(repo, "Third task", "src/three.txt", ["build-a"]);
}

function hook(event: string): ReturnType<typeof ariAsync> {
  return ariAsync(repo, ["hook", "claude", event], { stdin: JSON.stringify({ cwd: repo.root }) });
}

function sleepCheck(): Check {
  const report = JSON.parse(ari(repo, "doctor", "--json").stdout) as { checks: Check[] };
  const check = report.checks.find((candidate) => candidate.name === "sleep");
  if (check === undefined) throw new Error("ari doctor reported no sleep check");
  return check;
}

const ARCHIVED_STATUSES: [string, string, string | null][] = [
  ["build-a", "active", null],
  ["build-b", "archived", "build-a"],
  ["old-rule", "active", null],
  ["stale-fact", "archived", null],
];

describe("entries waiting to be archived make sleep due", () => {
  test("the facts count the duplicates and decayed entries that the pass would archive, also without candidates", async () => {
    await staleRepository();

    const facts = await readSleepFacts(repo.root);

    expect(facts).toMatchObject({ journaled: [], stale: 2 });
    expect(facts.activeBytes).toBeLessThanOrEqual(facts.maxBytes);
    expect(await readSleepFacts(repo.root, { candidates: false })).toMatchObject({ journaled: [], stale: 2 });
    const preview = ariJson<{ archived: Archived[] }>(repo, "memory", "--sleep", "--dry-run");
    expect(preview.data.archived).toEqual(ARCHIVED);
  });

  test("ari doctor reports them and --if-due runs the pass for them", async () => {
    await staleRepository();

    expect(sleepCheck()).toMatchObject({
      detail: expect.stringContaining("sleep is due: 2 entries wait to be archived as exact duplicates or by decay"),
      hint: "ari memory --sleep",
      status: "warn",
    });
    const run = ariJson<DueDocument>(repo, "memory", "--sleep", "--if-due");

    expect(run.data.due).toMatchObject({ due: true, journaled: [], reasons: ["stale", "candidates"], stale: 2 });
    expect(run.data.sleep?.archived).toEqual(ARCHIVED);
    expect(statuses(repo)).toEqual(ARCHIVED_STATUSES);
    expect(ariJson<DueDocument>(repo, "memory", "--sleep", "--if-due").data).toMatchObject({
      due: { due: false, reasons: [], stale: 0 },
      sleep: null,
    });
    expect(sleepCheck()).toMatchObject({ detail: "nothing to consolidate", status: "ok" });
  });

  test("the pre-compact hook runs the pass for them although no journal waits and the knowledge fits", async () => {
    await staleRepository();

    const compacted = await hook("pre-compact");

    expect(compacted).toMatchObject({ exitCode: 0, stdout: "" });
    expect(statuses(repo)).toEqual(ARCHIVED_STATUSES);
    expect(ledgerIds(repo)).toHaveLength(1);

    expect(await hook("pre-compact")).toMatchObject({ exitCode: 0, stdout: "" });
    expect(ledgerIds(repo)).toHaveLength(1);
  });

  test("the stop hook with knowledge.sleepOnStop runs the pass for them", async () => {
    await staleRepository();

    const stopped = await hook("stop");

    expect(stopped).toMatchObject({ exitCode: 0, stdout: "" });
    expect(statuses(repo)).toEqual(ARCHIVED_STATUSES);
    expect(ledgerIds(repo)).toHaveLength(1);
  });

  test("tasks without a context pack leave decay, the signal and the hooks quiet", async () => {
    configure(repo, { decayAfterTasks: 2 });
    addEntries(repo, ORIGINAL, STALE, RULE);
    await doneTask(repo, "First task", "src/one.txt");
    await doneTask(repo, "Second task", "src/two.txt");
    await doneTask(repo, "Third task", "src/three.txt");

    expect(await readSleepFacts(repo.root, { candidates: false })).toMatchObject({ journaled: [], stale: 0 });
    expect(sleepCheck()).toMatchObject({ status: "ok" });
    expect(await hook("pre-compact")).toMatchObject({ exitCode: 0, stdout: "" });
    expect(ledgerIds(repo)).toEqual([]);
    expect(statuses(repo)).toEqual([
      ["build-a", "active", null],
      ["old-rule", "active", null],
      ["stale-fact", "active", null],
    ]);
  });
});
