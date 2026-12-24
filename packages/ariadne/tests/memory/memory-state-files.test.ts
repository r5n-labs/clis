import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { AT } from "../helpers/tasks";
import { DESIGN, designText, isRoot, readEntry, save, snapshotIds, startSdlc, TASK } from "../snapshots/helpers";
import {
  addEntries,
  configure,
  doneReadingTask,
  doneTask,
  entry,
  ledgerIds,
  recordContextIds,
  statuses,
} from "./helpers";

const MODE_BITS = 0o777;
const PRIVATE_FILE = 0o600;
const PRIVATE_DIRECTORY = 0o700;
const OPEN_DIRECTORY = 0o755;
const OPEN_FILE = 0o644;
const READ_ONLY = 0o555;
const READ_ONLY_PRIVATE = 0o500;
const RUN_ID = "20261216T120000000Z-run";
const WITHOUT_MODES = process.platform === "win32";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function state(...parts: string[]): string {
  return join(repo.root, ".git", "ari", ...parts);
}

function modeOf(path: string): number {
  return statSync(path).mode & MODE_BITS;
}

function onlyFile(directory: string): string {
  const [name = ""] = readdirSync(directory).filter((item) => item.endsWith(".json"));
  return join(directory, name);
}

function hook(event: string, env: Record<string, string> = {}): ReturnType<typeof ari> {
  return ari(repo, ["hook", "claude", event], { env, stdin: JSON.stringify({ cwd: repo.root }) });
}

function journalPath(task: string): string {
  return state("journal", `${task}.jsonl`);
}

async function finishedWithJournal(): Promise<string> {
  const finished = await doneTask(repo, "Ship it", "src/done.txt");
  await recordContextIds(repo, finished, ["late-entry"]);
  return finished;
}

describe.skipIf(WITHOUT_MODES)("the modes of ari's memory state", () => {
  test("ledger entries, snapshots and journals are 0600 in directories of mode 0700", async () => {
    await finishedWithJournal();
    expect((await ari(repo, ["memory", "--sleep"])).exitCode).toBe(0);
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    await save(repo);
    const edit = await ari(repo, ["hook", "claude", "after-tool"], {
      stdin: JSON.stringify({ cwd: repo.root, tool_input: { file_path: join(repo.root, DESIGN) }, tool_name: "Write" }),
    });
    expect(edit.exitCode).toBe(0);

    for (const directory of [state("sleep"), state("snapshots"), state("journal")]) {
      expect(modeOf(directory)).toBe(PRIVATE_DIRECTORY);
    }
    expect(modeOf(onlyFile(state("sleep")))).toBe(PRIVATE_FILE);
    expect(modeOf(onlyFile(state("snapshots")))).toBe(PRIVATE_FILE);
    expect(modeOf(journalPath(TASK))).toBe(PRIVATE_FILE);
  });

  test("the next write tightens directories and a journal that an earlier version left open", async () => {
    const finished = await doneTask(repo, "Ship it", "src/done.txt");
    for (const directory of [state("sleep"), state("snapshots"), state("journal")]) {
      mkdirSync(directory, { recursive: true });
      chmodSync(directory, OPEN_DIRECTORY);
    }
    const line = JSON.stringify({ at: AT, detail: { path: "src/app.txt" }, task: finished, type: "edit" });
    writeFileSync(journalPath(finished), `${line}\n`);
    chmodSync(journalPath(finished), OPEN_FILE);

    await recordContextIds(repo, finished, ["late-entry"]);
    expect(modeOf(state("journal"))).toBe(PRIVATE_DIRECTORY);
    expect(modeOf(journalPath(finished))).toBe(PRIVATE_FILE);

    const pass = await ari(repo, ["memory", "--sleep", "--json"]);
    expect(JSON.parse(pass.stdout)).toMatchObject({ pruned: [{ events: 2, task: finished }] });
    expect(modeOf(state("sleep"))).toBe(PRIVATE_DIRECTORY);

    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    await save(repo);
    expect(modeOf(state("snapshots"))).toBe(PRIVATE_DIRECTORY);
  });

  test.skipIf(isRoot())("a directory that a person made read-only loses only its group and other bits", async () => {
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    mkdirSync(state("snapshots"), { recursive: true });
    chmodSync(state("snapshots"), READ_ONLY);

    try {
      const saved = await ari(repo, ["memory", "--snapshot"]);

      expect(saved.exitCode).toBe(1);
      expect(modeOf(state("snapshots"))).toBe(READ_ONLY_PRIVATE);
      expect(snapshotIds(repo)).toEqual([]);
    } finally {
      chmodSync(state("snapshots"), OPEN_DIRECTORY);
    }
  });
});

describe("the sleep pass from the hooks", () => {
  test("pre-compact runs it only when it is due, and still saves its snapshot", async () => {
    configure(repo, { decayAfterTasks: 1 });
    addEntries(repo, entry({ created: "2026-01-01", id: "stale-fact", text: "Old trivia nobody reads." }));
    await doneReadingTask(repo, "Ship it", "src/done.txt");
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));

    const result = await hook("pre-compact");

    expect(result).toMatchObject({ exitCode: 0, stderr: "", stdout: "" });
    expect(ledgerIds(repo)).toEqual([]);
    expect(statuses(repo)).toEqual([["stale-fact", "active", null]]);
    const [id = ""] = snapshotIds(repo);
    expect(readEntry(repo, id)).toMatchObject({ task: TASK, trigger: "pre-compact" });

    const manual = await ari(repo, ["memory", "--sleep", "--json"]);
    expect(JSON.parse(manual.stdout)).toMatchObject({
      archived: [{ id: "stale-fact", reason: "decay", supersededBy: null }],
    });
    expect(ledgerIds(repo)).toHaveLength(1);
  });

  test("neither the stop nor the pre-compact hook runs it while ari run drives the agent", async () => {
    configure(repo, { sleepOnStop: true });
    const finished = await finishedWithJournal();
    await startSdlc(repo);
    repo.write(DESIGN, designText("v1"));
    const inRun = { ARI_RUN: RUN_ID };

    const stopped = await hook("stop", inRun);
    const compacted = await hook("pre-compact", inRun);

    expect(stopped).toMatchObject({ exitCode: 0, stdout: "" });
    expect(compacted).toMatchObject({ exitCode: 0, stdout: "" });
    expect(existsSync(journalPath(finished))).toBe(true);
    expect(ledgerIds(repo)).toEqual([]);
    const [id = ""] = snapshotIds(repo);
    expect(readEntry(repo, id)).toMatchObject({ task: TASK, trigger: "pre-compact" });

    const manual = await ari(repo, ["memory", "--sleep", "--json"], { env: inRun });
    expect(manual.exitCode).toBe(0);
    expect(JSON.parse(manual.stdout)).toMatchObject({ pruned: [{ task: finished }] });
    expect(existsSync(journalPath(finished))).toBe(false);
    expect(ledgerIds(repo)).toHaveLength(1);
  });
});
