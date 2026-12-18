import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { designWriter, editConfig, featureContract, NO_RETRIES, PASS_VERDICT, standInReviewer } from "../helpers/run";
import { appendingNotifier, notifyEvents, readOutboxFile, setNotify, taskEvents } from "../helpers/run-notify";
import {
  basicContract,
  queueAgent,
  readyTasks,
  runAll,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const RUN_TIMEOUT_MS = 120_000;
const BREAK_CONFIG = "echo '{' > .ari/config.json";
const DESIGN_THEN_WORK = `case "$1" in *"Current stage: design."*) ${designWriter('"$id"')} ;; *) ${WRITE_OWN_FILE} ;; esac`;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function counted(action: string): string {
  const counter = marker("turn-count");
  return `n=$(cat '${counter}' 2>/dev/null || echo 0); n=$((n+1)); echo $n > '${counter}'; ${action}`;
}

function eventsOf(id: string): [string, string | null][] {
  return taskEvents(notifyEvents(repo))
    .filter((task) => task.id === id)
    .map((task) => [task.outcome, task.reason]);
}

function deliveredIds(): string[] {
  return Object.keys(readOutboxFile(repo)?.delivered ?? {}).toSorted();
}

async function launchCommit(path: string, text: string): Promise<string> {
  await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
  repo.write(path, text);
  return repo.commitAll(`launch change to ${path}`);
}

describe("the de-duplication of run.notify", () => {
  test(
    "delivers a second question after the person answered the first, in order",
    async () => {
      queueAgent(repo, counted('ari task "$id" --block "Question number $n"'));
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("q")]);

      const first = await runAll(repo);
      expect(taskOf(first.report, "q")).toMatchObject({ outcome: "blocked", reason: "Question number 1" });
      const answered = await ari(repo, ["approve", "q", "--answer", "Use v2"], { cwd: worktreeOf(repo, "q") });
      expect(answered.exitCode).toBe(0);
      const second = await runAll(repo);

      expect(taskOf(second.report, "q")).toMatchObject({ outcome: "blocked", reason: "Question number 2" });
      expect(eventsOf("q")).toEqual([
        ["blocked", "Question number 1"],
        ["blocked", "Question number 2"],
      ]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "announces a waiting task once while nothing about it changes",
    async () => {
      queueAgent(repo, DESIGN_THEN_WORK);
      standInReviewer(repo, `echo '${PASS_VERDICT}'`);
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agents");
      await readyTasks(repo, [featureContract({ scope: ["d/**"], title: "d" })]);

      await runAll(repo);
      await runAll(repo);
      const third = await runAll(repo);

      expect(taskOf(third.report, "d")).toMatchObject({ outcome: "waiting", stage: "design" });
      expect(eventsOf("d").map(([outcome]) => outcome)).toEqual(["waiting"]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "announces a task again when it stays in integration for a new reason",
    async () => {
      queueAgent(repo, DESIGN_THEN_WORK);
      standInReviewer(repo, `echo '${PASS_VERDICT}'`);
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agents");
      await readyTasks(repo, [
        featureContract({
          checks: { feature: { run: "test ! -e blocker.txt && ls d/file.txt" } },
          scope: ["d/**"],
          title: "d",
        }),
      ]);
      await runAll(repo);
      expect((await ari(repo, ["approve", "d"], { cwd: worktreeOf(repo, "d") })).exitCode).toBe(0);
      const firstTip = await launchCommit("blocker.txt", "blocks d\n");

      const failed = await runAll(repo);
      const secondTip = await launchCommit("other.txt", "moves the branch\n");
      const again = await runAll(repo);

      expect(taskOf(failed.report, "d").reason).toContain(`ari verify --base ${firstTip}`);
      expect(taskOf(again.report, "d").outcome).toBe("integration");
      expect(taskOf(again.report, "d").reason).toContain(`ari verify --base ${secondTip}`);
      const events = eventsOf("d");
      expect(events.map(([outcome]) => outcome)).toEqual(["waiting", "integration", "integration"]);
      expect(events[1]?.[1]).toContain(firstTip);
      expect(events[2]?.[1]).toContain(secondTip);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "announces a run.setup that fails the same way in two runs once",
    async () => {
      queueAgent(repo, WRITE_OWN_FILE);
      editConfig(repo, (config) => {
        config.run = { setup: [["sh", "-c", "exit 3"]] };
      });
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agent and setup");
      await readyTasks(repo, [basicContract("a")]);

      const first = await runAll(repo);
      const second = await runAll(repo);

      expect(taskOf(first.report, "a").outcome).toBe("skipped");
      expect(taskOf(second.report, "a")).toMatchObject({
        outcome: "skipped",
        reason: taskOf(first.report, "a").reason,
      });
      expect(eventsOf("a")).toEqual([["skipped", taskOf(first.report, "a").reason]]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "announces a task that its loop skipped once, also when the next run's recovery keeps it skipped",
    async () => {
      queueAgent(repo, counted(`if [ $n -le 1 ]; then ${BREAK_CONFIG}; exit 0; fi; ${WRITE_OWN_FILE}`));
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("k")]);

      const first = await runAll(repo);
      const second = await runAll(repo);

      expect(taskOf(first.report, "k").outcome).toBe("skipped");
      expect(taskOf(second.report, "k").outcome).toBe("skipped");
      expect(eventsOf("k").map(([outcome]) => outcome)).toEqual(["skipped"]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "announces a task that stays unavailable once, and again when it is blocked",
    async () => {
      queueAgent(repo, "exit 3");
      editConfig(repo, (config) => {
        config.run = NO_RETRIES;
      });
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a")]);

      const first = await runAll(repo);
      await readyTasks(repo, [basicContract("c")]);
      const second = await runAll(repo);

      expect(taskOf(first.report, "a").outcome).toBe("unavailable");
      expect(second.report.reason).toContain("Two tasks ended unavailable");
      expect(taskOf(second.report, "a").outcome).toBe("unavailable");
      expect(taskOf(second.report, "a").reason).not.toBe(taskOf(first.report, "a").reason);
      expect(eventsOf("a").map(([outcome]) => outcome)).toEqual(["unavailable"]);

      const third = await runAll(repo);

      expect(taskOf(third.report, "a").outcome).toBe("blocked");
      expect(eventsOf("a").map(([outcome]) => outcome)).toEqual(["unavailable", "blocked"]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "announces an unchanged skip once across a run that stopped before it, and forgets integrated tasks afterwards",
    async () => {
      const outage = marker("agent-down");
      queueAgent(repo, `if [ -e '${outage}' ]; then exit 3; fi; ${WRITE_OWN_FILE}`);
      editConfig(repo, (config) => {
        config.run = NO_RETRIES;
      });
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("s")]);
      await repo.git("switch", "--quiet", "-c", "ari/task/s");
      await repo.commitAll("work on s outside the run");
      await repo.git("switch", "--quiet", "main");

      const first = await runAll(repo);
      writeFileSync(outage, "");
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);
      const stopped = await runAll(repo);
      rmSync(outage);
      const third = await runAll(repo);
      const keptByThird = deliveredIds();
      const fourth = await runAll(repo);

      expect(taskOf(first.report, "s").outcome).toBe("skipped");
      expect(stopped.report.reason).toContain("Two tasks ended unavailable");
      expect(stopped.report.tasks.some((task) => task.id === "s")).toBe(false);
      expect(taskOf(third.report, "s")).toMatchObject({ outcome: "skipped", reason: taskOf(first.report, "s").reason });
      expect(taskOf(third.report, "a").outcome).toBe("integrated");
      expect(eventsOf("s").map(([outcome]) => outcome)).toEqual(["skipped"]);
      expect(keptByThird).toEqual(["a", "b", "s"]);
      expect(taskOf(fourth.report, "s").outcome).toBe("skipped");
      expect(deliveredIds()).toEqual(["s"]);
    },
    RUN_TIMEOUT_MS,
  );
});
