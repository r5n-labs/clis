import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runEvent } from "../../src/services/run-notify/events";
import {
  dueEvents,
  emptyOutbox,
  entryKey,
  flushOutbox,
  forgetStarted,
  NOTIFY_RETRY_BASE_MS,
  NOTIFY_RETRY_CAP_MS,
  type Outbox,
  queueRun,
  queueTask,
  readOutbox,
  readQueuedOutbox,
  retryDelay,
  seededOutbox,
  withdrawRun,
  writeOutbox,
} from "../../src/services/run-notify/outbox";
import type { NotifyFailure } from "../../src/services/run-notify/send";
import { notifyLogPath, notifyOutboxPath, pathsUnder, type RunPaths } from "../../src/services/run-queue/paths";
import { writeReport } from "../../src/services/run-queue/report";
import type { ReportTask, RunQueueReport } from "../../src/services/run-queue/report-schema";
import { reportOf, taskEntry } from "../helpers/run-watch";

const MS_PER_SECOND = 1000;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const START_MS = Date.parse("2026-12-11T10:00:00.000Z");
const RUNS_THAT_FAIL = 30;
const DELAYS_SECONDS = [30, 60, 120, 240, 480, 960, 1920, 3600, 3600, 3600];
const FIRST_RUN = "20261211T100000000Z";
const SECOND_RUN = "20261211T110000000Z";
const THIRD_RUN = "20261211T120000000Z";
const FAILURE: NotifyFailure = { cause: "exit", warning: "run.notify exited 1" };
const WORKTREE = "/work/project/.ari-worktrees/a";
const ANSWER = { command: 'ari approve a --answer "<answer>"', cwd: WORKTREE };
const SAVED = (): boolean => true;
const NOT_FINISHED = (): boolean => false;

type FakeClock = { now: () => number; tick: (ms: number) => void; clock: () => string };

function fakeClock(): FakeClock {
  const state = { ms: START_MS };
  return {
    clock: () => new Date(state.ms).toISOString(),
    now: () => state.ms,
    tick: (ms) => {
      state.ms += ms;
    },
  };
}

function entry(id: string, outcome: ReportTask["outcome"], fields: Partial<ReportTask> = {}): ReportTask {
  return { ...taskEntry(id, outcome, 1), worktree: `/work/project/.ari-worktrees/${id}`, ...fields };
}

function report(run = FIRST_RUN, tasks: ReportTask[] = []): RunQueueReport {
  return reportOf({ run, tasks });
}

function queued(outbox: Outbox): [string, number][] {
  return outbox.pending.map((item) => [item.event.task?.id ?? `run ${item.event.run}`, item.attempts]);
}

function sender(results: (NotifyFailure | null)[], sent: string[] = []) {
  return async (event: Outbox["pending"][number]["event"], heading: string): Promise<NotifyFailure | null> => {
    sent.push(`${event.task?.id ?? "run"}|${heading}`);
    return results.shift() ?? null;
  };
}

describe("the retry schedule of queued notifications", () => {
  test("waits min(30 s x 2^(attempts-1), 1 h) after a failed attempt", () => {
    const delays = DELAYS_SECONDS.map((_, index) => retryDelay(index + 1) / MS_PER_SECOND);

    expect(delays).toEqual(DELAYS_SECONDS);
    expect(retryDelay(1)).toBe(NOTIFY_RETRY_BASE_MS);
    expect(retryDelay(1000)).toBe(NOTIFY_RETRY_CAP_MS);
  });

  test("is due when never attempted, at the first flush of a later run, and otherwise once the delay has passed", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    queueTask(outbox, report(), entry("a", "blocked"), false);
    expect(dueEvents(outbox, time.now(), null)).toHaveLength(1);

    await flushOutbox(outbox, sender([FAILURE]), time.clock, FIRST_RUN, SAVED);
    time.tick(NOTIFY_RETRY_BASE_MS - 1);

    expect(dueEvents(outbox, time.now(), null)).toEqual([]);
    expect(dueEvents(outbox, time.now(), FIRST_RUN)).toEqual([]);
    expect(dueEvents(outbox, time.now(), SECOND_RUN)).toHaveLength(1);
    time.tick(1);
    expect(dueEvents(outbox, time.now(), null)).toHaveLength(1);
  });
});

describe("the queue of notifications", () => {
  test("keeps one event per task and one run event, the newest of each", () => {
    const outbox = emptyOutbox();
    queueTask(outbox, report(), entry("a", "blocked", { action: ANSWER, reason: "Question 1" }), false);
    queueRun(outbox, runEvent(report(FIRST_RUN)), NOT_FINISHED);
    queueTask(outbox, report(), entry("a", "blocked", { action: ANSWER, reason: "Question 2" }), false);
    queueRun(outbox, runEvent(report(SECOND_RUN)), NOT_FINISHED);

    expect(outbox.pending.map((item) => [item.event.kind, item.event.task?.reason ?? item.event.run])).toEqual([
      ["task", "Question 2"],
      ["run", SECOND_RUN],
    ]);
  });

  test("queues nothing for an entry equal to the queued or the delivered event, and keys unavailable on outcome and stage", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    const blocked = entry("a", "blocked", { action: ANSWER, reason: "Which API?", stage: "implement" });
    expect(queueTask(outbox, report(), blocked, false)).toBe(true);
    expect(queueTask(outbox, report(SECOND_RUN), blocked, false)).toBe(false);
    await flushOutbox(outbox, sender([null]), time.clock, FIRST_RUN, SAVED);
    expect(queueTask(outbox, report(SECOND_RUN), blocked, false)).toBe(false);

    const unavailable = entry("b", "unavailable", { reason: "logs/one/b-1.log", stage: "implement" });
    queueTask(outbox, report(), unavailable, false);
    expect(queueTask(outbox, report(), { ...unavailable, reason: "logs/two/b-1.log" }, false)).toBe(false);
    expect(queueTask(outbox, report(), { ...unavailable, stage: "review" }, false)).toBe(true);
  });

  test("sends the due events in order, stops at the first failure and moves the failed event to the end", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    for (const id of ["a", "b", "c"]) queueTask(outbox, report(), entry(id, "waiting"), false);
    const sent: string[] = [];
    let saves = 0;

    const flushed = await flushOutbox(outbox, sender([null, FAILURE], sent), time.clock, FIRST_RUN, () => {
      saves += 1;
      return true;
    });

    expect(flushed).toEqual({ delivered: 1, failure: FAILURE });
    expect(sent.map((line) => line.split("|")[0])).toEqual(["a", "b"]);
    expect(queued(outbox)).toEqual([
      ["c", 0],
      ["b", 1],
    ]);
    expect(outbox.delivered.get("a")).toEqual(entryKey(entry("a", "waiting")));
    expect(saves).toBe(2);
  });

  test("keeps an event whose send fails in 30 runs a minute apart and delivers it in the first run whose send succeeds", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    queueTask(outbox, report(), entry("a", "blocked", { action: ANSWER, reason: "Which API?" }), false);
    const sent: string[] = [];

    for (let run = 1; run <= RUNS_THAT_FAIL; run++) {
      await flushOutbox(outbox, sender([FAILURE], sent), time.clock, `run-${run}`, SAVED);
      time.tick(MS_PER_MINUTE);
    }

    expect(queued(outbox)).toEqual([["a", RUNS_THAT_FAIL]]);
    expect(sent).toHaveLength(RUNS_THAT_FAIL);

    const flushed = await flushOutbox(outbox, sender([null], sent), time.clock, "run-31", SAVED);

    expect(flushed).toEqual({ delivered: 1, failure: null });
    expect(outbox.pending).toEqual([]);
    expect(sent.at(-1)).toEndWith(`task a blocked (attempt ${RUNS_THAT_FAIL + 1})`);
    expect(sent[0]).toEndWith("task a blocked");
  });

  test("forgets a delivered key when the task's loop starts, but keeps an unavailable one", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    queueTask(outbox, report(), entry("a", "blocked", { action: ANSWER, reason: "Which API?" }), false);
    queueTask(outbox, report(), entry("b", "unavailable", { stage: "implement" }), false);
    await flushOutbox(outbox, sender([null, null]), time.clock, FIRST_RUN, SAVED);

    expect(forgetStarted(outbox, "a")).toBe(true);
    expect(forgetStarted(outbox, "b")).toBe(false);
    expect(outbox.delivered.has("a")).toBe(false);
    expect(outbox.delivered.has("b")).toBe(true);
    expect(forgetStarted(outbox, "never-announced")).toBe(false);
  });

  test("replaces a queued event with a fresh one after a start, even when the keys are equal", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    const blocked = entry("a", "blocked", { action: ANSWER, reason: "Which API?" });
    queueTask(outbox, report(), blocked, false);
    await flushOutbox(outbox, sender([FAILURE]), time.clock, FIRST_RUN, SAVED);

    expect(forgetStarted(outbox, "a")).toBe(true);
    expect(queueTask(outbox, report(SECOND_RUN), blocked, true)).toBe(true);

    expect(queued(outbox)).toEqual([["a", 0]]);
    expect(outbox.pending[0]?.event.run).toBe(SECOND_RUN);
  });

  test("prunes only the delivered keys of the tasks that the run counts as finished", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    for (const id of ["a", "b"]) queueTask(outbox, report(), entry(id, "integrated"), false);
    await flushOutbox(outbox, sender([null, null]), time.clock, FIRST_RUN, SAVED);

    queueRun(outbox, runEvent(report()), (id) => id === "a");

    expect([...outbox.delivered.keys()]).toEqual(["b"]);
  });

  test("stops sending once a save fails, keeping the rest queued", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    for (const id of ["a", "b"]) queueTask(outbox, report(), entry(id, "waiting"), false);
    const sent: string[] = [];

    const flushed = await flushOutbox(outbox, sender([null, null], sent), time.clock, null, () => false);

    expect(flushed).toEqual({ delivered: 1, failure: null });
    expect(sent.map((line) => line.split("|")[0])).toEqual(["a"]);
    expect(queued(outbox)).toEqual([["b", 0]]);
  });

  test("withdraws an interrupted run's own run event and gives back the run event it replaced", () => {
    const outbox = emptyOutbox();
    queueRun(outbox, runEvent(report(FIRST_RUN)), NOT_FINISHED);
    queueTask(outbox, report(SECOND_RUN), entry("a", "blocked", { action: ANSWER, reason: "Which API?" }), false);
    const replaced = queueRun(outbox, runEvent(report(SECOND_RUN)), NOT_FINISHED);

    expect(withdrawRun(outbox, THIRD_RUN, replaced)).toBe(false);
    expect(withdrawRun(outbox, SECOND_RUN, replaced)).toBe(true);

    expect(queued(outbox)).toEqual([
      ["a", 0],
      [`run ${FIRST_RUN}`, 0],
    ]);
    expect(withdrawRun(outbox, SECOND_RUN, replaced)).toBe(false);
  });
});

describe("notify.json", () => {
  let parent = "";
  let paths: RunPaths;

  beforeEach(() => {
    parent = realpathSync(mkdtempSync(join(tmpdir(), "ari-outbox-")));
    paths = pathsUnder(join(parent, "git"), parent);
  });

  afterEach(() => {
    rmSync(parent, { force: true, recursive: true });
  });

  function sentIn(run: string): void {
    mkdirSync(join(paths.logs, run), { recursive: true });
    writeFileSync(notifyLogPath(paths, run), "[ari] sent\n");
  }

  test("reads back what it writes", async () => {
    const time = fakeClock();
    const outbox = emptyOutbox();
    queueTask(outbox, report(), entry("a", "blocked", { action: ANSWER, reason: "Which API?" }), false);
    queueTask(outbox, report(), entry("b", "waiting", { stage: "design" }), false);
    await flushOutbox(outbox, sender([null, FAILURE]), time.clock, FIRST_RUN, SAVED);
    queueRun(outbox, runEvent(report(FIRST_RUN, [entry("a", "blocked")])), NOT_FINISHED);

    expect(writeOutbox(paths, outbox)).toBeNull();

    expect(readQueuedOutbox(paths)).toEqual(outbox);
  });

  test("seeds the announced entries other than skipped from the newest earlier report whose run sent events", () => {
    writeReport(
      paths,
      report(FIRST_RUN, [
        entry("w", "waiting", { stage: "design" }),
        entry("s", "skipped", { reason: "run.setup failed" }),
        entry("r", "running", { stage: "implement" }),
      ]),
    );
    sentIn(FIRST_RUN);
    writeReport(paths, report(SECOND_RUN, [entry("x", "blocked", { stage: "implement" })]));

    const seeded = seededOutbox(paths, THIRD_RUN);

    expect([...seeded.delivered.keys()]).toEqual(["w"]);
    expect(seeded.delivered.get("w")).toEqual(entryKey(entry("w", "waiting", { stage: "design" })));
    expect(seeded.pending).toEqual([]);
    expect([...seededOutbox(paths, FIRST_RUN).delivered.keys()]).toEqual([]);
  });

  test("matches a seeded entry that an older recorder left without a stage once, then keeps the full key", () => {
    writeReport(paths, report(FIRST_RUN, [entry("u", "unavailable", { reason: "the agent could not start" })]));
    sentIn(FIRST_RUN);
    const outbox = seededOutbox(paths, SECOND_RUN);
    const now = entry("u", "unavailable", { reason: "the agent could not start", stage: "implement" });

    expect(outbox.delivered.get("u")).toEqual({ outcome: "unavailable" });
    expect(queueTask(outbox, report(SECOND_RUN), now, false)).toBe(true);
    expect(outbox.pending).toEqual([]);
    expect(outbox.delivered.get("u")).toEqual(entryKey(now));
    expect(queueTask(outbox, report(SECOND_RUN), { ...now, stage: "review" }, false)).toBe(true);
    expect(queued(outbox)).toEqual([["u", 0]]);
  });

  test("seeds a missing file without a warning and an unreadable one with one", () => {
    writeReport(paths, report(FIRST_RUN, [entry("w", "waiting", { stage: "design" })]));
    sentIn(FIRST_RUN);

    const missing = readOutbox(paths, SECOND_RUN);
    writeFileSync(notifyOutboxPath(paths), "{");
    const unreadable = readOutbox(paths, SECOND_RUN);

    expect(missing.warning).toBeNull();
    expect([...missing.outbox.delivered.keys()]).toEqual(["w"]);
    expect(unreadable.warning).toStartWith(`${notifyOutboxPath(paths)} cannot be read (`);
    expect([...unreadable.outbox.delivered.keys()]).toEqual(["w"]);
    expect(readQueuedOutbox(paths)).toBeNull();
  });

  test("returns a warning instead of throwing when it cannot write", () => {
    mkdirSync(join(notifyOutboxPath(paths), "blocker"), { recursive: true });

    expect(writeOutbox(paths, emptyOutbox())).toStartWith(`${notifyOutboxPath(paths)} cannot be written (`);
  });
});
