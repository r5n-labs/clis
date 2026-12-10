import { describe, expect, test } from "bun:test";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { basicContract, type QueueReport, readyTasks, taskOf } from "../helpers/run-queue";
import { counted, countingCheck, finished, startWorkers, WAIT_POLLS, workersAgent } from "../helpers/workers";

const RUN_TIMEOUT_MS = 120_000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function counting(id: string) {
  return basicContract(id, { checks: { exists: { run: countingCheck(repo, id) } } });
}

describe("ari run --all --workers 2 integration", () => {
  test(
    "rebases a task that finishes after another was integrated, re-runs only its checks and lands both in order",
    async () => {
      workersAgent(
        repo,
        [
          "started",
          'if [ "$id" = x ]; then',
          `  n=0; until git rev-parse --quiet --verify ari/integration:y/file.txt >/dev/null || [ $n -ge ${WAIT_POLLS} ]; do sleep 0.1; n=$((n+1)); done`,
          "fi",
          "write_own",
          "ended",
        ].join("\n"),
      );
      await repo.commitAll("agent");
      await readyTasks(repo, [counting("x"), counting("y")]);

      const result = await finished(startWorkers(repo, ["--workers", "2", "--json"]));

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(taskOf(report, "x").outcome).toBe("integrated");
      expect(taskOf(report, "y").outcome).toBe("integrated");
      const [xCommit, xParent] = (await repo.git("log", "-1", "--format=%H %P", "ari/integration")).split(" ");
      expect(xCommit).toBe(taskOf(report, "x").commit ?? "");
      expect(xParent).toBe(taskOf(report, "y").commit ?? "");
      expect(await repo.git("show", "ari/integration:y/file.txt")).toBe("done");
      expect(counted(repo, "y")).toBeGreaterThan(0);
      expect(counted(repo, "x")).toBe(counted(repo, "y") + 1);
    },
    RUN_TIMEOUT_MS,
  );
});
