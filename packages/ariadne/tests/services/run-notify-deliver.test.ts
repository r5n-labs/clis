import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deliverQueued } from "../../src/services/run-notify/deliver";
import {
  emptyOutbox,
  NOTIFY_RETRY_BASE_MS,
  NOTIFY_RETRY_CAP_MS,
  notificationsDue,
  queueTask,
  writeOutbox,
} from "../../src/services/run-notify/outbox";
import { type RunPaths, runPaths } from "../../src/services/run-queue/paths";
import { writeReport } from "../../src/services/run-queue/report";
import { readConfig } from "../../src/services/store";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  appendingNotifier,
  eventSummary,
  eventsFile,
  failingNotifier,
  type NotifySettings,
  notifyEvents,
  notifyLog,
  outboxPath,
  readOutboxFile,
  setNotify,
  taskEvents,
} from "../helpers/run-notify";
import { basicContract, queueAgent, readyTasks, runDirectory } from "../helpers/run-queue";
import { IDLE_PREFIX, reportCount, reportOf, startWatch, taskEntry } from "../helpers/run-watch";
import { waitFor } from "../helpers/workers";

const RUN = "20261211T100000000Z";
const START_MS = Date.parse("2026-12-11T10:30:00.000Z");
const SIGTERM_EXIT_CODE = 143;
const HOLD_SECONDS = 60;
const HELPER = join(import.meta.dir, "..", "helpers", "deliver-queued.ts");
const SEALED_DIRECTORY = 0o500;
const OPEN_DIRECTORY = 0o700;
const PRIVATE_FILE = 0o600;
const CHECKS = 3;
const MS_PER_MINUTE = 60_000;
const WATCH_INTERVAL_SECONDS = 5;
const WATCH_TIMEOUT_MS = 180_000;
const UNWRITABLE = /notify\.json cannot be written \(.*\); the watch sends no queued notification until it can$/;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

type FakeTime = { clock: () => string; tick: (ms: number) => void; now: () => number };

function fakeTime(): FakeTime {
  const state = { ms: START_MS };
  return {
    clock: () => new Date(state.ms).toISOString(),
    now: () => state.ms,
    tick: (ms) => {
      state.ms += ms;
    },
  };
}

function marker(name: string): string {
  return join(repo.parent, name);
}

async function queuedBlock(notify: NotifySettings, ids: readonly string[] = ["q"]): Promise<RunPaths> {
  setNotify(repo, notify);
  const paths = await runPaths(repo.root);
  const blocked = ids.map((id) => ({
    ...taskEntry(id, "blocked", 1),
    action: { command: `ari approve ${id} --answer "<answer>"`, cwd: join(repo.root, ".ari-worktrees", id) },
    reason: "Which API?",
    worktree: join(repo.root, ".ari-worktrees", id),
  }));
  const report = reportOf({ branch: "ari/integration", root: repo.root, run: RUN, tasks: blocked });
  writeReport(paths, report);
  const outbox = emptyOutbox();
  for (const entry of blocked) queueTask(outbox, report, entry, false);
  expect(writeOutbox(paths, outbox)).toBeNull();
  return paths;
}

function attempts(): number[] | undefined {
  return readOutboxFile(repo)?.pending.map((entry) => entry.attempts);
}

async function deliver(paths: RunPaths, time: FakeTime) {
  return deliverQueued({ clock: time.clock, config: readConfig(repo.root), paths, root: repo.root });
}

describe("the watch's delivery of queued notifications", () => {
  test("sends a due event under lock.json and leaves no lock behind", async () => {
    const paths = await queuedBlock({ command: appendingNotifier(repo) });
    const time = fakeTime();
    expect(notificationsDue(paths, time.now())).toBe(true);

    const delivery = await deliver(paths, time);

    expect(delivery).toEqual({ delivered: 1, failures: [] });
    expect(eventSummary(notifyEvents(repo))).toEqual([["task", RUN, "q", "blocked"]]);
    expect(existsSync(paths.lock)).toBe(false);
    expect(readOutboxFile(repo)?.pending).toEqual([]);
    expect(readOutboxFile(repo)?.delivered.q).toMatchObject({ outcome: "blocked", reason: "Which API?" });
    expect(readFileSync(notifyLog(repo, RUN), "utf8")).toContain("task q blocked");
    expect(notificationsDue(paths, time.now())).toBe(false);
  });

  test("sends nothing while a lock.json exists, and leaves that lock alone", async () => {
    const paths = await queuedBlock({ command: appendingNotifier(repo) });
    writeFileSync(paths.lock, "a run holds this\n");

    const delivery = await deliver(paths, fakeTime());

    expect(delivery).toBeNull();
    expect(notifyEvents(repo)).toEqual([]);
    expect(readFileSync(paths.lock, "utf8")).toBe("a run holds this\n");
    expect(readOutboxFile(repo)?.pending.map((entry) => entry.attempts)).toEqual([0]);
  });

  test("records a failed attempt, removes the lock, and delivers the event once the backoff has passed and the notifier works", async () => {
    const outage = marker("chat-down");
    writeFileSync(outage, "");
    const paths = await queuedBlock({ command: failingNotifier(repo, outage) });
    const time = fakeTime();

    const failed = await deliver(paths, time);

    expect(failed?.delivered).toBe(0);
    expect(failed?.failures.map((failure) => failure.cause)).toEqual(["exit"]);
    expect(existsSync(paths.lock)).toBe(false);
    expect(readOutboxFile(repo)?.pending.map((entry) => [entry.attempts, entry.lastRun])).toEqual([[1, null]]);
    time.tick(NOTIFY_RETRY_BASE_MS - 1);
    expect(notificationsDue(paths, time.now())).toBe(false);
    time.tick(1);
    expect(notificationsDue(paths, time.now())).toBe(true);
    rmSync(outage);

    const delivered = await deliver(paths, time);

    expect(delivered).toEqual({ delivered: 1, failures: [] });
    expect(eventSummary(notifyEvents(repo))).toEqual([["task", RUN, "q", "blocked"]]);
    expect(readFileSync(notifyLog(repo, RUN), "utf8")).toContain("task q blocked (attempt 2)");
  });

  test("removes lock.json when it is interrupted during a send, and keeps the event queued", async () => {
    const held = marker("notify-held");
    const hold = marker("notify-hold");
    writeFileSync(hold, "");
    const paths = await queuedBlock({
      command: ["sh", "-c", `: > '${held}'; while [ -e '${hold}' ]; do sleep 0.1; done; cat >> '${eventsFile(repo)}'`],
      timeoutSeconds: HOLD_SECONDS,
    });
    const child = Bun.spawn([process.execPath, HELPER, repo.root], {
      cwd: repo.root,
      env: { ...repo.env, ARI_TRUST_CONFIG: "1" },
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
    });
    await waitFor(() => existsSync(held), "the held notifier");
    expect(JSON.parse(readFileSync(paths.lock, "utf8"))).toMatchObject({ pid: child.pid, run: RUN });

    child.kill("SIGTERM");

    expect(await child.exited).toBe(SIGTERM_EXIT_CODE);
    rmSync(hold);
    expect(existsSync(paths.lock)).toBe(false);
    expect(notifyEvents(repo)).toEqual([]);
    expect(readOutboxFile(repo)?.pending.map((entry) => [entry.event.task?.id ?? null, entry.attempts])).toEqual([
      ["q", 0],
    ]);
  });

  test.skipIf(process.getuid?.() === 0)(
    "returns a lock.json that cannot be created as a failure instead of throwing, and sends nothing",
    async () => {
      const paths = await queuedBlock({ command: appendingNotifier(repo) });
      chmodSync(paths.run, SEALED_DIRECTORY);
      try {
        const delivery = await deliver(paths, fakeTime());

        expect(delivery?.delivered).toBe(0);
        expect(delivery?.failures.map((failure) => failure.cause)).toEqual(["lock"]);
        expect(delivery?.failures[0]?.warning).toStartWith(`${paths.lock} cannot be created (`);
      } finally {
        chmodSync(paths.run, OPEN_DIRECTORY);
      }
      expect(notifyEvents(repo)).toEqual([]);
      expect(attempts()).toEqual([0]);
    },
  );

  test.skipIf(process.getuid?.() === 0)(
    "returns a lock.json that cannot be removed after the sends as a failure instead of throwing",
    async () => {
      const lock = join(runDirectory(repo), "lock.json");
      const paths = await queuedBlock({ command: appendingNotifier(repo, `chmod 000 '${lock}'`) });

      const delivery = await deliver(paths, fakeTime());

      expect(delivery?.delivered).toBe(1);
      expect(delivery?.failures.map((failure) => failure.cause)).toEqual(["lock"]);
      expect(delivery?.failures[0]?.warning).toStartWith(`${paths.lock} cannot be removed (`);
      expect(delivery?.failures[0]?.warning).toEndWith("; the watch no longer holds it, so remove it by hand");
      expect(existsSync(paths.lock)).toBe(true);
      chmodSync(paths.lock, PRIVATE_FILE);
      expect(JSON.parse(readFileSync(paths.lock, "utf8"))).toMatchObject({ pid: process.pid, run: RUN });
      expect(taskEvents(notifyEvents(repo)).map((task) => task.id)).toEqual(["q"]);
      expect(readOutboxFile(repo)?.pending).toEqual([]);
    },
  );

  test("stops sending and reports it when notify.json cannot be written after a send", async () => {
    const outbox = outboxPath(repo);
    const paths = await queuedBlock(
      { command: appendingNotifier(repo, `rm -f '${outbox}'; mkdir -p '${join(outbox, "blocker")}'`) },
      ["q", "r"],
    );

    const delivery = await deliver(paths, fakeTime());

    expect(delivery?.delivered).toBe(1);
    expect(delivery?.failures.map((failure) => failure.cause)).toEqual(["queue"]);
    expect(delivery?.failures[0]?.warning).toMatch(UNWRITABLE);
    expect(taskEvents(notifyEvents(repo)).map((task) => task.id)).toEqual(["q"]);
    expect(existsSync(paths.lock)).toBe(false);
  });

  test.skipIf(process.platform !== "darwin")(
    "sends nothing while notify.json can be read but not replaced, so no check sends the same event again",
    async () => {
      const paths = await queuedBlock({ command: appendingNotifier(repo) });
      const time = fakeTime();
      const outbox = outboxPath(repo);
      expect(Bun.spawnSync(["chflags", "uchg", outbox]).exitCode).toBe(0);
      const deliveries = [];
      try {
        for (let check = 0; check < CHECKS; check++) {
          expect(notificationsDue(paths, time.now())).toBe(true);
          deliveries.push(await deliver(paths, time));
          time.tick(MS_PER_MINUTE);
        }
      } finally {
        Bun.spawnSync(["chflags", "nouchg", outbox]);
      }

      expect(deliveries.map((delivery) => delivery?.failures.map((failure) => failure.cause))).toEqual(
        Array(CHECKS).fill(["queue"]),
      );
      expect(deliveries.every((delivery) => delivery?.delivered === 0)).toBe(true);
      expect(deliveries[0]?.failures[0]?.warning).toMatch(UNWRITABLE);
      expect(notifyEvents(repo)).toEqual([]);
      expect(attempts()).toEqual([0]);
      expect(existsSync(paths.lock)).toBe(false);
    },
  );
});

describe("ari run --all --watch with run.notify", () => {
  test(
    "delivers a queued notification between passes once it is due and the notifier works again, without a pass",
    async () => {
      const outage = marker("chat-down");
      writeFileSync(outage, "");
      queueAgent(repo, `ari task "$id" --block "Which API?"`);
      setNotify(repo, { command: failingNotifier(repo, outage) });
      await repo.commitAll("agent and notify");
      await readyTasks(repo, [basicContract("b")]);
      const watch = startWatch(repo, ["--interval", String(WATCH_INTERVAL_SECONDS), "--json"]);
      await watch.waitForStderr(IDLE_PREFIX);
      const passes = reportCount(repo);
      const queued = readOutboxFile(repo);
      expect(queued?.pending.map((entry) => [entry.event.kind, entry.attempts > 0])).toEqual([
        ["task", true],
        ["run", true],
      ]);
      rmSync(outage);
      const longAgo = new Date(Date.now() - NOTIFY_RETRY_CAP_MS).toISOString();
      const pending = queued?.pending.map((entry) => ({ ...entry, lastAttempt: longAgo }));
      writeFileSync(outboxPath(repo), JSON.stringify({ ...queued, pending }));

      await watch.waitForStderr("ari run: delivered 2 queued notification(s)");
      const lockLeft = existsSync(join(runDirectory(repo), "lock.json"));
      watch.child.kill("SIGTERM");
      await watch.ended();

      expect(lockLeft).toBe(false);
      expect(reportCount(repo)).toBe(passes);
      expect(readOutboxFile(repo)?.pending).toEqual([]);
      expect(eventSummary(notifyEvents(repo)).map(([kind, , id, outcome]) => [kind, id, outcome])).toEqual([
        ["task", "b", "blocked"],
        ["run", null, null],
      ]);
    },
    WATCH_TIMEOUT_MS,
  );
});
