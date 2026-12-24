import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { INTERRUPTED_LINE } from "../../src/services/run-prompt";
import { LEASE, waitForRecordedGroup } from "../helpers/agent-group";
import { ari, CLI_ENTRY, cliEnv } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { designWriter, featureContract, PASS_VERDICT, standInReviewer } from "../helpers/run";
import {
  basicContract,
  type ErrorDocument,
  type QueueAgent,
  type QueueReport,
  readyTasks,
  runAll,
  runDirectory,
  taskOf,
  worktreeOf,
} from "../helpers/run-queue";
import { finished, fixtureFile, newestReport, starts, startWorkers, waitFor, workersAgent } from "../helpers/workers";

const SIGKILL = 9;
const BACKGROUND_SECONDS = 60;
const RUN_TIMEOUT_MS = 120_000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function file(name: string): string {
  return fixtureFile(repo, name);
}

function leaseText(id: string): string {
  return readFileSync(join(runDirectory(repo), "tasks", `${id}.json`), "utf8");
}

function adopted(id: string): boolean {
  return newestReport(repo)?.recovered.some((entry) => entry.id === id && entry.kind === "adopted") ?? false;
}

async function refused(cwd: string, args: string[]): Promise<ErrorDocument["error"]> {
  const result = await ari(repo, args, { cwd });
  expect(result.exitCode).toBe(1);
  return (JSON.parse(result.stdout) as ErrorDocument).error;
}

async function orphanedAgent(body: string): Promise<QueueAgent> {
  const leader = file("s-task.leader");
  const agent = workersAgent(repo, `echo $$ > '${leader}'\n${body}`);
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("s-task")]);
  const run = startWorkers(repo, ["--workers", "2", "--json"]);
  await waitFor(() => starts(repo, "s-task").length === 1, "the agent of s-task");
  const child = starts(repo, "s-task")[0]?.ppid ?? 0;
  await waitForRecordedGroup(repo, "s-task", leader, [run.pid, child]);
  run.child.kill(SIGKILL);
  await run.child.exited;
  process.kill(child, SIGKILL);
  await waitFor(() => !alive(child), "the killed child");
  return agent;
}

function personRun(args: string[]): Bun.Subprocess<"ignore", "pipe", "pipe"> {
  return Bun.spawn([process.execPath, CLI_ENTRY, ...args], {
    cwd: worktreeOf(repo, "s-task"),
    env: cliEnv(repo),
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
}

describe("ari run in a leased task worktree", () => {
  test(
    "refuses while a run owns the lease that its recovery took from a dead run",
    async () => {
      workersAgent(
        repo,
        [
          "started",
          'case "$id" in',
          `  r-task) await_file "${file("release")}" && write_own ;;`,
          `  *) case "$1" in *"Current stage: design."*) ${designWriter('"$id"')} ;; *) write_own ;; esac ;;`,
          "esac",
          "ended",
        ].join("\n"),
      );
      standInReviewer(repo, `echo '${PASS_VERDICT}'`);
      await repo.commitAll("agents");
      await readyTasks(repo, [featureContract({ scope: ["w/**"], title: "w" })]);
      const first = await runAll(repo);
      expect(taskOf(first.report, "w").outcome).toBe("waiting");
      await readyTasks(repo, [basicContract("r-task")]);
      const run = startWorkers(repo, ["--workers", "2", "--json"]);
      try {
        await waitFor(() => starts(repo, "r-task").length === 1, "the agent of r-task");
        const lease = leaseText("w");
        const status = await repo.gitIn(worktreeOf(repo, "w"), "status", "--porcelain");

        for (const args of [
          ["run", "--json"],
          ["run", "--task", "w", "--json"],
        ]) {
          const error = await refused(worktreeOf(repo, "w"), args);
          expect(error._tag).toBe("RunInProgress");
          expect(error.message).toContain(`pid ${run.pid}`);
        }
        expect(leaseText("w")).toBe(lease);
        expect(await repo.gitIn(worktreeOf(repo, "w"), "status", "--porcelain")).toBe(status);
      } finally {
        writeFileSync(file("release"), "");
        await finished(run);
      }
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "refuses --task with another task where a dead run's lease names this worktree",
    async () => {
      await orphanedAgent(["started", `await_file "${file("release")}" && write_own`, "ended"].join("\n"));
      const lease = leaseText("s-task");
      const status = await repo.gitIn(worktreeOf(repo, "s-task"), "status", "--porcelain");
      try {
        const error = await refused(worktreeOf(repo, "s-task"), ["run", "--task", "other", "--json"]);

        expect(error._tag).toBe("RunInTaskWorktree");
        expect(error.message).toContain('"s-task"');
        expect(leaseText("s-task")).toBe(lease);
        expect(await repo.gitIn(worktreeOf(repo, "s-task"), "status", "--porcelain")).toBe(status);
      } finally {
        writeFileSync(file("release"), "");
      }
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "stops the agent group that a dead run left before its own agent starts, and resumes with the interrupted line",
    async () => {
      const agent = await orphanedAgent(
        [
          "started",
          'case "$1" in',
          `  *"was interrupted before ari checked it"*) for p in $(cat "${file("first-leader")}" "${file("first-background")}"); do kill -0 "$p" 2>/dev/null && : > "${file("old-alive")}"; done; write_own ;;`,
          `  *) sleep ${BACKGROUND_SECONDS} & echo $! > "${file("first-background")}"; echo $$ > "${file("first-leader")}"; await_file "${file("never")}" ;;`,
          "esac",
          "ended",
        ].join("\n"),
      );
      await waitFor(() => existsSync(file("first-background")), "the background process");
      const group = ["first-leader", "first-background"].map((name) => Number(readFileSync(file(name), "utf8")));
      expect(group.every(alive)).toBe(true);
      const prompts = agent.prompts().length;

      const result = await ari(repo, ["run", "--task", "s-task", "--json"], { cwd: worktreeOf(repo, "s-task") });

      expect(result.exitCode).toBe(0);
      expect(existsSync(file("old-alive"))).toBe(false);
      for (const pid of group) expect(alive(pid)).toBe(false);
      expect(agent.prompts()[prompts]).toContain(INTERRUPTED_LINE);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "writes itself into a dead run's lease before its agent starts and is adopted by a run started meanwhile",
    async () => {
      await orphanedAgent(
        [
          "started",
          'case "$1" in',
          `  *"was interrupted before ari checked it"*) cp ${LEASE} "${file("lease-copy.json")}" && mv "${file("lease-copy.json")}" "${file("lease-at-start.json")}"; await_file "${file("second-release")}" && write_own ;;`,
          `  *) await_file "${file("release")}" ;;`,
          "esac",
          "ended",
        ].join("\n"),
      );
      writeFileSync(file("release"), "");
      await waitFor(
        () => existsSync(file("markers.log")) && readFileSync(file("markers.log"), "utf8").includes("end s-task"),
        "the first agent to end",
      );
      const person = personRun(["run", "--json"]);
      try {
        await waitFor(() => existsSync(file("lease-at-start.json")), "the person's agent");
        expect(JSON.parse(readFileSync(file("lease-at-start.json"), "utf8")).pid).toBe(person.pid);

        const run = startWorkers(repo, ["--workers", "2", "--json"]);
        await waitFor(() => adopted("s-task"), "the run to adopt s-task");
        expect(starts(repo, "s-task")).toHaveLength(2);
        writeFileSync(file("second-release"), "");
        const result = await finished(run);

        expect(await person.exited).toBe(0);
        expect(result.exitCode).toBe(0);
        const report = JSON.parse(result.stdout) as QueueReport;
        expect(report.recovered).toContainEqual(expect.objectContaining({ id: "s-task", kind: "adopted" }));
        expect(taskOf(report, "s-task").outcome).toBe("integrated");
        expect(starts(repo, "s-task")).toHaveLength(2);
      } finally {
        writeFileSync(file("second-release"), "");
        await person.exited;
      }
    },
    RUN_TIMEOUT_MS,
  );
});
