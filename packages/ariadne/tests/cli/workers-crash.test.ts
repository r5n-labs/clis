import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { waitForRecordedGroup } from "../helpers/agent-group";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import {
  basicContract,
  type ErrorDocument,
  type QueueReport,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  worktreeOf,
} from "../helpers/run-queue";
import {
  adoptedInNewestReport,
  finished,
  fixtureFile,
  indexOf,
  starts,
  startWorkers,
  waitFor,
  workersAgent,
} from "../helpers/workers";

const SIGKILL = 9;
const BACKGROUND_SECONDS = 60;
const RUN_TIMEOUT_MS = 120_000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function file(name: string): string {
  return fixtureFile(repo, name);
}

function pidIn(name: string): number {
  return Number(readFileSync(file(name), "utf8").trim());
}

async function attemptsOnBranch(id: string): Promise<number> {
  return JSON.parse(await repo.git("show", `ari/integration:.ari/tasks/${id}.json`)).attempts;
}

async function releasedAgent(): Promise<void> {
  workersAgent(
    repo,
    [
      `echo $$ > "${file("$id.leader")}"`,
      "started",
      `case "$id" in s-task) await_file "${file("release")}" && write_own ;; *) write_own ;; esac`,
      "ended",
    ].join("\n"),
  );
  await repo.commitAll("agent");
}

async function crashedSupervisor(): Promise<number> {
  const run = startWorkers(repo, ["--workers", "2", "--json"]);
  await waitFor(() => starts(repo, "s-task").length === 1, "the agent of s-task");
  const child = starts(repo, "s-task")[0]?.ppid ?? 0;
  await waitForRecordedGroup(repo, "s-task", file("s-task.leader"), [run.pid, child]);
  run.child.kill(SIGKILL);
  await run.child.exited;
  return child;
}

function leaseText(id: string): string {
  return readFileSync(join(runDirectory(repo), "tasks", `${id}.json`), "utf8");
}

describe("a worker that dies", () => {
  test(
    "makes its task skipped with its agent group stopped while the other task is integrated, and the next run resumes it",
    async () => {
      workersAgent(
        repo,
        [
          "started",
          'case "$1" in',
          '  *"was interrupted before ari checked it"*) write_own; ended ;;',
          `  *) if [ "$id" = k-task ]; then sleep ${BACKGROUND_SECONDS} & echo $! > "${file("background")}"; echo $$ > "${file("leader")}"; await_file "${file("never")}"; else write_own; ended; fi ;;`,
          "esac",
        ].join("\n"),
      );
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("k-task"), basicContract("o-task")]);
      const run = startWorkers(repo, ["--workers", "2", "--json"]);
      await waitFor(() => existsSync(file("leader")) && existsSync(file("background")), "the agent of k-task");
      const worker = starts(repo, "k-task")[0]?.ppid ?? 0;
      await waitForRecordedGroup(repo, "k-task", file("leader"), [run.pid, worker]);
      const group = [pidIn("leader"), pidIn("background")];

      process.kill(worker, SIGKILL);
      const result = await finished(run);

      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.stdout) as QueueReport;
      const skipped = taskOf(report, "k-task");
      expect(skipped.outcome).toBe("skipped");
      expect(skipped.reason).toContain(join(runDirectory(repo), "workers", report.run, "k-task.log"));
      expect(taskOf(report, "o-task").outcome).toBe("integrated");
      await waitFor(() => !group.some((pid) => alive(pid)), "the agent group of k-task to exit");

      const next = await runAll(repo);

      expect(next.exitCode).toBe(0);
      expect(taskOf(next.report, "k-task").outcome).toBe("integrated");
      expect(await attemptsOnBranch("k-task")).toBe(0);
    },
    RUN_TIMEOUT_MS,
  );
});

describe("a supervisor that dies", () => {
  test(
    "leaves its child working, refuses a person's run there, and the next run adopts the child and integrates its task",
    async () => {
      await releasedAgent();
      await readyTasks(repo, [basicContract("s-task")]);
      const child = await crashedSupervisor();
      expect(alive(child)).toBe(true);
      const lease = leaseText("s-task");
      const status = await repo.gitIn(worktreeOf(repo, "s-task"), "status", "--porcelain");

      for (const args of [
        ["run", "--task", "s-task", "--json"],
        ["run", "--json"],
      ]) {
        const refused = await ari(repo, args, { cwd: worktreeOf(repo, "s-task") });
        expect(refused.exitCode).toBe(1);
        const { error } = JSON.parse(refused.stdout) as ErrorDocument;
        expect(error._tag).toBe("RunInProgress");
        expect(error.message).toContain(`pid ${child}`);
      }
      expect(leaseText("s-task")).toBe(lease);
      expect(await repo.gitIn(worktreeOf(repo, "s-task"), "status", "--porcelain")).toBe(status);

      const second = startWorkers(repo, ["--workers", "2", "--json"]);
      await waitFor(() => adoptedInNewestReport(repo, "s-task"), "the second run to adopt s-task");
      writeFileSync(file("release"), "");
      const result = await finished(second);

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(report.recovered.map((entry) => entry.kind)).toEqual(expect.arrayContaining(["lock", "adopted"]));
      expect(taskOf(report, "s-task").outcome).toBe("integrated");
      expect(starts(repo, "s-task")).toHaveLength(1);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "is adopted by a run with one worker, which starts no other agent until the adopted one has ended",
    async () => {
      await releasedAgent();
      await readyTasks(repo, [basicContract("s-task")]);
      await crashedSupervisor();
      await readyTasks(repo, [basicContract("t-second")]);

      const second = startWorkers(repo, ["--json"]);
      await waitFor(() => adoptedInNewestReport(repo, "s-task"), "the run to adopt s-task");
      expect(starts(repo, "t-second")).toHaveLength(0);
      writeFileSync(file("release"), "");
      const result = await finished(second);

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(report.workers).toBe(1);
      expect(taskOf(report, "s-task").outcome).toBe("integrated");
      expect(taskOf(report, "t-second").outcome).toBe("integrated");
      expect(starts(repo, "s-task")).toHaveLength(1);
      expect(indexOf(repo, "start", "t-second")).toBeGreaterThan(indexOf(repo, "end", "s-task"));
    },
    RUN_TIMEOUT_MS,
  );
});
