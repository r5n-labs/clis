import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig, NO_RETRIES, PASS_VERDICT } from "../helpers/run";
import {
  heldPid,
  holderScript,
  ledgerAgent,
  ledgerReviewer,
  logsDirectory,
  modeOf,
  numberedLines,
  PRIVATE_DIRECTORY,
  PRIVATE_FILE,
  reviewedContract,
  runIds,
  stopHolder,
  turnsDirectory,
  turnsOf,
} from "../helpers/run-ledger";
import { type QueueReport, readyTasks, runAll, runDirectory, taskOf, WRITE_OWN_FILE } from "../helpers/run-queue";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));
const holders: string[] = [];
const OLDER_RUNS = 25;
const KEPT_RUNS = 20;

afterEach(() => {
  for (const pidFile of holders.splice(0)) stopHolder(pidFile);
});

function writes(id: string): string {
  return `mkdir -p ${id} && echo done > ${id}/file.txt`;
}

function noisy(id: string): string {
  return `echo out-${id}; echo err-${id} >&2; ${writes(id)}`;
}

function holderFile(name: string): string {
  const pidFile = join(repo.parent, `${name}.pid`);
  holders.push(pidFile);
  return pidFile;
}

async function report(): Promise<QueueReport> {
  const shown = await ari(repo, ["run", "--report", "--json"]);
  return JSON.parse(shown.stdout) as QueueReport;
}

function logLines(path: string): string[] {
  return readFileSync(path, "utf8").trimEnd().split("\n").sort();
}

function onlyRun(): string {
  const [run = ""] = runIds(turnsDirectory(repo));
  return run;
}

describe("where an agent's output goes", () => {
  test("text mode keeps stdout and stderr apart and logs both", async () => {
    ledgerAgent(repo, noisy("txt"));
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("txt", { pack: "basic" })]);

    const result = await ari(repo, ["run", "--task", "txt"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("out-txt");
    expect(result.stdout).not.toContain("err-txt");
    expect(result.stderr).toContain("err-txt");
    expect(result.stderr).not.toContain("out-txt");
    const [launch] = turnsOf(repo, onlyRun(), "txt");
    const log = String(launch?.log);
    expect(logLines(log)).toEqual(["err-txt", "out-txt"]);
    expect(modeOf(log)).toBe(PRIVATE_FILE);
    expect(modeOf(logsDirectory(repo))).toBe(PRIVATE_DIRECTORY);
    expect(modeOf(logsDirectory(repo, onlyRun()))).toBe(PRIVATE_DIRECTORY);
  });

  test("JSON mode keeps stdout for the document, for one task and for the queue", async () => {
    ledgerAgent(repo, `echo out-$id; echo err-$id >&2; ${WRITE_OWN_FILE}`);
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("q", { pack: "basic" })]);

    const queued = await runAll(repo);

    expect(queued.exitCode).toBe(0);
    expect(queued.stderr).toContain("out-q");
    expect(queued.stderr).toContain("err-q");
    expect(queued.stdout).not.toContain("out-q");
    const queuedLog = String(turnsOf(repo, queued.report.run, "q")[0]?.log);
    expect(logLines(queuedLog)).toEqual(["err-q", "out-q"]);

    ledgerAgent(repo, noisy("one"));
    await repo.commitAll("agent for one");
    await readyTasks(repo, [reviewedContract("one", { pack: "basic" })]);
    const single = await ari(repo, ["run", "--task", "one", "--json"]);

    expect(single.exitCode).toBe(0);
    expect(JSON.parse(single.stdout).task).toBe("one");
    expect(single.stdout).not.toContain("out-one");
    expect(single.stderr).toContain("out-one");
    expect(single.stderr).toContain("err-one");
    const run = runIds(turnsDirectory(repo)).find((id) => id !== queued.report.run) ?? "";
    expect(logLines(String(turnsOf(repo, run, "one")[0]?.log))).toEqual(["err-one", "out-one"]);
  });

  test("a reviewer's stdout goes only into its log and its stderr also reaches ari's stderr", async () => {
    ledgerAgent(repo, writes("rv"));
    ledgerReviewer(repo, `echo err-review >&2; echo '${PASS_VERDICT}'`);
    await repo.commitAll("agents");
    await readyTasks(repo, [reviewedContract("rv")]);

    const result = await ari(repo, ["run", "--task", "rv", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain("err-review");
    expect(result.stderr).not.toContain('"verdict"');
    expect(result.stdout).not.toContain('"verdict"');
    const review = turnsOf(repo, onlyRun(), "rv").find((line) => line.role === "review" && line.type === "launch");
    const log = String(review?.log);
    expect(log.endsWith("rv-2-review.log")).toBe(true);
    expect(readFileSync(log, "utf8")).toContain("err-review");
    expect(readFileSync(log, "utf8")).toContain(PASS_VERDICT);
    expect(modeOf(log)).toBe(PRIVATE_FILE);
  });
});

describe("the log of an unavailable task", () => {
  test("names the task turn that gave no result and its last 20 lines", async () => {
    ledgerAgent(repo, `case "$id" in lost) ${numberedLines(30)}; exit 2 ;; esac; ${WRITE_OWN_FILE}`);
    editConfig(repo, (config) => {
      config.run = NO_RETRIES;
    });
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("lost", { pack: "basic" }), reviewedContract("kept", { pack: "basic" })]);

    await runAll(repo);
    const shown = await report();

    const lost = taskOf(shown, "lost") as unknown as Record<string, unknown>;
    expect(lost.outcome).toBe("unavailable");
    expect(lost.log).toBe(join(logsDirectory(repo, shown.run), "lost-1.log"));
    expect(String(lost.tail).split("\n")).toEqual(Array.from({ length: 20 }, (_, index) => `line ${index + 11}`));
    expect((taskOf(shown, "kept") as unknown as Record<string, unknown>).tail).toBeNull();
    expect(modeOf(join(runDirectory(repo), "reports", `${shown.run}.json`))).toBe(PRIVATE_FILE);
    expect(modeOf(join(runDirectory(repo), "reports"))).toBe(PRIVATE_DIRECTORY);
  });

  test("names the review agent that gave no verdict and its last 20 lines", async () => {
    ledgerAgent(repo, WRITE_OWN_FILE);
    ledgerReviewer(repo, `case "$1" in *lost*) ${numberedLines(30)} ;; *) echo '${PASS_VERDICT}' ;; esac`);
    editConfig(repo, (config) => {
      config.run = NO_RETRIES;
    });
    await repo.commitAll("agents");
    await readyTasks(repo, [reviewedContract("lost"), reviewedContract("kept")]);

    await runAll(repo);
    const shown = await report();

    const lost = taskOf(shown, "lost") as unknown as Record<string, unknown>;
    expect(lost.outcome).toBe("unavailable");
    expect(lost.log).toBe(join(logsDirectory(repo, shown.run), "lost-2-review.log"));
    expect(String(lost.tail).split("\n")).toEqual(Array.from({ length: 20 }, (_, index) => `line ${index + 11}`));
    const kept = taskOf(shown, "kept") as unknown as Record<string, unknown>;
    expect(kept.outcome).toBe("integrated");
    expect(kept.tail).toBeNull();
  });
});

describe("a process that holds an agent's output open", () => {
  test("cannot keep a task turn from ending", async () => {
    const pidFile = holderFile("task-holder");
    ledgerAgent(repo, `${holderScript(repo, pidFile)}; ${writes("held")}`);
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("held", { pack: "basic" })]);

    const result = await ari(repo, ["run", "--task", "held", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(alive(heldPid(pidFile) ?? 0)).toBe(true);
    const exit = turnsOf(repo, onlyRun(), "held").find((line) => line.type === "exit");
    expect(exit?.truncated).toBe(true);
    const log = String(turnsOf(repo, onlyRun(), "held")[0]?.log);
    const lines = readFileSync(log, "utf8").trimEnd().split("\n");
    expect(lines.at(-1)?.startsWith("[ari] stopped reading output")).toBe(true);
  });

  test("cannot keep a review from passing", async () => {
    const pidFile = holderFile("review-holder");
    ledgerAgent(repo, writes("seen"));
    ledgerReviewer(repo, `${holderScript(repo, pidFile)}; echo '${PASS_VERDICT}'`);
    await repo.commitAll("agents");
    await readyTasks(repo, [reviewedContract("seen")]);

    const result = await ari(repo, ["run", "--task", "seen", "--json"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).outcome).toBe("done");
    expect(alive(heldPid(pidFile) ?? 0)).toBe(true);
    const exit = turnsOf(repo, onlyRun(), "seen").find((line) => line.type === "exit" && line.role === "review");
    expect(exit?.truncated).toBe(true);
  });
});

describe("retention", () => {
  test("keeps the turns files and logs of the newest 20 runs", async () => {
    const older = Array.from(
      { length: OLDER_RUNS },
      (_, index) => `20200101T0000000${String(index).padStart(2, "0")}Z`,
    );
    mkdirSync(turnsDirectory(repo), { recursive: true });
    for (const run of older) {
      writeFileSync(join(turnsDirectory(repo), `${run}.jsonl`), "");
      mkdirSync(logsDirectory(repo, run), { recursive: true });
    }
    ledgerAgent(repo, writes("kept"));
    await repo.commitAll("agent");
    await readyTasks(repo, [reviewedContract("kept", { pack: "basic" })]);

    const result = await ari(repo, ["run", "--task", "kept", "--json"]);

    expect(result.exitCode).toBe(0);
    const turns = runIds(turnsDirectory(repo));
    const logs = readdirSync(logsDirectory(repo)).sort();
    const current = turns.find((run) => !older.includes(run)) ?? "";
    const expected = [...older.slice(-(KEPT_RUNS - 1)), current];
    expect(turns).toEqual(expected);
    expect(logs).toEqual(expected);
  });
});
