import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  appendingNotifier,
  eventSummary,
  eventsFile,
  failingNotifier,
  notifyEvents,
  notifyLog,
  outboxPath,
  readOutboxFile,
  runEvents,
  setNotify,
  taskEvents,
} from "../helpers/run-notify";
import {
  basicContract,
  queueAgent,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
} from "../helpers/run-queue";
import { newestReport, waitFor } from "../helpers/workers";

const RUN_TIMEOUT_MS = 120_000;
const SIGTERM_EXIT_CODE = 143;
const PRIVATE_FILE_MODE = 0o600;
const MODE_BITS = 0o777;
const HOLD_SECONDS = 60;
const BLOCKER = `case "$id" in b|q) ari task "$id" --block "Which API?" ;; *) ${WRITE_OWN_FILE} ;; esac`;
const UNREADABLE =
  /^.*notify\.json cannot be read \(.*\); ari starts a new queue of notifications from the newest report that sent any$/;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

async function blockedTask(notify: string[]): Promise<void> {
  queueAgent(repo, BLOCKER);
  setNotify(repo, { command: notify, timeoutSeconds: HOLD_SECONDS });
  await repo.commitAll("agent and notify");
  await readyTasks(repo, [basicContract("b")]);
}

describe("the queue of run.notify events", () => {
  test(
    "keeps an event whose send failed in notify.json and delivers it in the next run, before that run's own",
    async () => {
      const outage = marker("chat-down");
      await blockedTask(failingNotifier(repo, outage));
      writeFileSync(outage, "");

      const first = await runAll(repo);
      const queued = readOutboxFile(repo);
      const mode = existsSync(outboxPath(repo)) ? statSync(outboxPath(repo)).mode & MODE_BITS : null;
      rmSync(outage);
      const second = await runAll(repo);

      expect(eventSummary(notifyEvents(repo))).toEqual([
        ["task", first.report.run, "b", "blocked"],
        ["run", first.report.run, null, null],
        ["run", second.report.run, null, null],
      ]);
      expect(taskOf(first.report, "b").outcome).toBe("blocked");
      expect(first.report.warnings).toHaveLength(1);
      expect(first.report.warnings[0]).toMatch(/^run\.notify exited 1; its output is in .*notify\.log$/);
      expect(second.report.warnings).toEqual([]);
      expect(mode).toBe(PRIVATE_FILE_MODE);
      expect(queued?.version).toBe(1);
      expect(
        queued?.pending.map((entry) => [entry.event.kind, entry.event.task?.id ?? null, entry.attempts, entry.lastRun]),
      ).toEqual([
        ["task", "b", 1, first.report.run],
        ["run", null, 1, first.report.run],
      ]);
      const delivered = readOutboxFile(repo);
      expect(delivered?.pending).toEqual([]);
      expect(delivered?.delivered.b).toMatchObject({ outcome: "blocked", reason: "Which API?" });
      expect(readFileSync(notifyLog(repo, second.report.run), "utf8")).toContain("task b blocked (attempt 2)");
    },
    RUN_TIMEOUT_MS,
  );

  test("writes no notify.json in a run without run.notify", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);

    const { report } = await runAll(repo);

    expect(taskOf(report, "a").outcome).toBe("integrated");
    expect(existsSync(outboxPath(repo))).toBe(false);
  });

  test(
    "warns once about an unreadable notify.json, sends nothing the newest report announced and sends the run's new events",
    async () => {
      await blockedTask(appendingNotifier(repo));
      const first = await runAll(repo);
      writeFileSync(outboxPath(repo), "{");
      await readyTasks(repo, [basicContract("c")]);

      const second = await runAll(repo);

      expect(second.report.warnings).toHaveLength(1);
      expect(second.report.warnings[0]).toMatch(UNREADABLE);
      expect(eventSummary(notifyEvents(repo))).toEqual([
        ["task", first.report.run, "b", "blocked"],
        ["run", first.report.run, null, null],
        ["task", second.report.run, "c", "integrated"],
        ["run", second.report.run, null, null],
      ]);
      expect(readOutboxFile(repo)?.pending).toEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "seeds a missing notify.json from the newest report that sent events, so the first run after an upgrade sends nothing again",
    async () => {
      await blockedTask(appendingNotifier(repo));
      const first = await runAll(repo);
      rmSync(outboxPath(repo), { force: true });

      const second = await runAll(repo);

      expect(second.report.warnings).toEqual([]);
      expect(eventSummary(notifyEvents(repo))).toEqual([
        ["task", first.report.run, "b", "blocked"],
        ["run", first.report.run, null, null],
        ["run", second.report.run, null, null],
      ]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "seeds nothing from a report whose run sent no events, so a task that run left is announced",
    async () => {
      queueAgent(repo, BLOCKER);
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("b")]);
      const first = await runAll(repo);
      expect(existsSync(notifyLog(repo, first.report.run))).toBe(false);
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("notify");

      const second = await runAll(repo);

      expect(taskOf(second.report, "b").outcome).toBe("blocked");
      expect(eventSummary(notifyEvents(repo))).toEqual([
        ["task", second.report.run, "b", "blocked"],
        ["run", second.report.run, null, null],
      ]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "goes on with one warning when notify.json can be neither read nor written, and still sends the run's events",
    async () => {
      queueAgent(repo, WRITE_OWN_FILE);
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agent and notify");
      await readyTasks(repo, [basicContract("a")]);
      mkdirSync(join(outboxPath(repo), "blocker"), { recursive: true });

      const { exitCode, report } = await runAll(repo);

      expect(exitCode).toBe(0);
      expect(report.state).toBe("finished");
      expect(taskOf(report, "a").outcome).toBe("integrated");
      expect(report.warnings).toHaveLength(1);
      expect(report.warnings[0]).toMatch(UNREADABLE);
      expect(eventSummary(notifyEvents(repo))).toEqual([
        ["task", report.run, "a", "integrated"],
        ["run", report.run, null, null],
      ]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "sends nothing after an interrupt and delivers the queued event in the next run",
    async () => {
      const held = marker("notify-held");
      const hold = marker("notify-hold");
      writeFileSync(hold, "");
      await blockedTask([
        "sh",
        "-c",
        `: > '${held}'; while [ -e '${hold}' ]; do sleep 0.1; done; cat >> '${eventsFile(repo)}'`,
      ]);
      const run = spawnAri(repo, ["run", "--all", "--json"]);
      await waitFor(() => existsSync(held), "the held notifier");

      run.kill("SIGTERM");

      expect(await run.exited).toBe(SIGTERM_EXIT_CODE);
      const interrupted = newestReport(repo);
      expect(interrupted?.state).toBe("interrupted");
      rmSync(hold);
      expect(notifyEvents(repo)).toEqual([]);
      expect(readOutboxFile(repo)?.pending.map((entry) => [entry.event.task?.id ?? null, entry.attempts])).toEqual([
        ["b", 0],
      ]);

      const next = await runAll(repo);

      expect(eventSummary(notifyEvents(repo))).toEqual([
        ["task", interrupted?.run ?? "", "b", "blocked"],
        ["run", next.report.run, null, null],
      ]);
      expect(runEvents(notifyEvents(repo))).toHaveLength(1);
      expect(taskEvents(notifyEvents(repo))[0]?.reason).toBe("Which API?");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "withdraws the run event of a run interrupted at its last send point, so no later run announces it",
    async () => {
      const held = marker("notify-held");
      const hold = marker("notify-hold");
      writeFileSync(hold, "");
      await blockedTask([
        "sh",
        "-c",
        `e=$(cat); case "$e" in *'"kind":"run"'*) : > '${held}'; while [ -e '${hold}' ]; do sleep 0.1; done ;; esac; printf '%s\\n' "$e" >> '${eventsFile(repo)}'`,
      ]);
      const run = spawnAri(repo, ["run", "--all", "--json"]);
      await waitFor(() => existsSync(held), "the held run event");

      run.kill("SIGTERM");

      expect(await run.exited).toBe(SIGTERM_EXIT_CODE);
      rmSync(hold);
      const interrupted = newestReport(repo);
      expect(interrupted?.state).toBe("interrupted");
      expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
      expect(readOutboxFile(repo)?.pending).toEqual([]);

      const next = await runAll(repo);

      expect(eventSummary(notifyEvents(repo))).toEqual([
        ["task", interrupted?.run ?? "", "b", "blocked"],
        ["run", next.report.run, null, null],
      ]);
    },
    RUN_TIMEOUT_MS,
  );
});
