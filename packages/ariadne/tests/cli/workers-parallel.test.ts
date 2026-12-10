import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { basicContract, type QueueReport, readyTasks, runDirectory, taskOf, worktreeOf } from "../helpers/run-queue";
import { finished, indexOf, sawEachOther, starts, startWorkers, workersAgent } from "../helpers/workers";

const TASKS = ["a", "b", "c"];
const WORKERS = 2;
const RUN_TIMEOUT_MS = 120_000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function launchState(): Promise<Record<string, string>> {
  return {
    branch: await repo.git("symbolic-ref", "HEAD"),
    head: await repo.git("rev-parse", "HEAD"),
    index: await repo.git("ls-files", "--stage"),
    status: await repo.git("status", "--porcelain", "--untracked-files=all"),
  };
}

describe("ari run --all --workers 2", () => {
  test(
    "runs two disjoint tasks at once in two child processes, starts the third when one ends and leaves nothing behind",
    async () => {
      workersAgent(
        repo,
        ["started", 'case "$id" in a) await_start b ;; b) await_start a ;; esac', "write_own", "ended"].join("\n"),
      );
      await repo.commitAll("agent");
      await readyTasks(
        repo,
        TASKS.map((id) => basicContract(id)),
      );
      const fork = await repo.git("rev-parse", "HEAD");
      const before = await launchState();

      const run = startWorkers(repo, ["--workers", String(WORKERS), "--json"]);
      const result = await finished(run);

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(report.workers).toBe(WORKERS);
      for (const id of TASKS) expect(taskOf(report, id).outcome).toBe("integrated");

      expect(sawEachOther(repo, "a", "b")).toBe(true);
      expect(indexOf(repo, "start", "c")).toBeGreaterThan(
        Math.min(indexOf(repo, "end", "a"), indexOf(repo, "end", "b")),
      );
      const started = starts(repo);
      expect(started.map((marker) => marker.id).sort()).toEqual(TASKS);
      expect(Math.max(...started.map((marker) => marker.running))).toBeLessThanOrEqual(WORKERS);
      for (const marker of started) expect(marker.cwd).toBe(worktreeOf(repo, marker.id));
      const [first, second] = [starts(repo, "a")[0], starts(repo, "b")[0]];
      expect(first?.ppid).not.toBe(second?.ppid);
      expect([first?.ppid, second?.ppid]).not.toContain(run.pid);

      const subjects = (await repo.git("log", "--format=%s", `${fork}..ari/integration`)).split("\n");
      expect(subjects.sort()).toEqual(TASKS);
      for (const id of TASKS) {
        const commit = await repo.git("log", "-1", "--format=%H", "--grep", `Ariadne task ${id} `, "ari/integration");
        const files = (await repo.git("show", "--name-only", "--format=", commit)).split("\n");
        expect(files).toContain(`${id}/file.txt`);
        expect(files).toContain(`.ari/tasks/${id}.json`);
        expect(JSON.parse(await repo.git("show", `${commit}:.ari/tasks/${id}.json`)).status).toBe("done");
      }

      const worktrees = (await repo.git("worktree", "list", "--porcelain"))
        .split("\n")
        .filter((line) => line.startsWith("worktree "));
      expect(worktrees).toEqual([`worktree ${repo.root}`]);
      expect(await repo.git("branch", "--list", "ari/task/*")).toBe("");
      const leases = join(runDirectory(repo), "tasks");
      expect(existsSync(leases) ? readdirSync(leases) : []).toEqual([]);
      expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
      for (const marker of started) expect(alive(marker.ppid)).toBe(false);
      expect(await launchState()).toEqual(before);
    },
    RUN_TIMEOUT_MS,
  );
});
