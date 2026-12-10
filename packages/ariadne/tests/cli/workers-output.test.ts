import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import { basicContract, type QueueReport, readyTasks, taskOf, worktreeOf } from "../helpers/run-queue";
import { finished, startWorkers, workersAgent, workersDirectory } from "../helpers/workers";

const TASKS = ["o1", "o2"];
const PRIVATE_FILE = 0o600;
const PRIVATE_DIRECTORY = 0o700;
const MODE_BITS = 0o777;
const RUN_TIMEOUT_MS = 120_000;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function mode(path: string): number {
  return statSync(path).mode & MODE_BITS;
}

async function printingTasks(): Promise<void> {
  workersAgent(repo, ['echo "out-$id"', 'echo "err-$id" >&2', "write_own"].join("\n"));
  await repo.commitAll("agent");
  await readyTasks(
    repo,
    TASKS.map((id) => basicContract(id)),
  );
}

function agentLines(text: string): string[] {
  return text.split("\n").filter((line) => /(out|err)-o\d/.test(line));
}

describe("the output of ari run --all --workers 2", () => {
  test(
    "keeps the report on stdout, the supervisor's lines on stderr and each child's output in its own private files",
    async () => {
      await printingTasks();

      const result = await finished(startWorkers(repo, ["--workers", "2", "--json"]));

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(agentLines(result.stdout)).toEqual([]);
      expect(agentLines(result.stderr)).toEqual([]);
      expect(report.workers).toBe(2);
      const directory = join(workersDirectory(repo), report.run);
      expect(mode(directory)).toBe(PRIVATE_DIRECTORY);
      const stderrLines = result.stderr.split("\n").filter((line) => line.length > 0);
      const expected: string[] = [];
      for (const id of TASKS) {
        const other = TASKS.find((candidate) => candidate !== id) ?? "";
        const log = join(directory, `${id}.log`);
        const resultFile = join(directory, `${id}.json`);
        expect(taskOf(report, id).worker).toEqual({ exitCode: 0, log, result: resultFile });
        expect(mode(log)).toBe(PRIVATE_FILE);
        expect(mode(resultFile)).toBe(PRIVATE_FILE);
        const logText = readFileSync(log, "utf8");
        expect(logText).toContain(`out-${id}`);
        expect(logText).toContain(`err-${id}`);
        expect(logText).not.toContain(`out-${other}`);
        expect(logText).not.toContain(`err-${other}`);
        expect((JSON.parse(readFileSync(resultFile, "utf8")) as { outcome: string }).outcome).toBe("done");
        const turnLog = taskOf(report, id).log ?? "";
        expect(turnLog.startsWith(workersDirectory(repo))).toBe(false);
        expect(readFileSync(turnLog, "utf8")).toContain(`out-${id}`);
        expected.push(`ari run: ${id} started in ${worktreeOf(repo, id)}; its output is in ${log}`);
        expected.push(`ari run: ${id} integrated`);
      }
      expect(stderrLines.sort()).toEqual(expected.sort());
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "prints the report text and no agent line in text mode",
    async () => {
      await printingTasks();

      const result = await finished(startWorkers(repo, ["--workers", "2"]));

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toMatch(/^Run \S+ is finished on ari\/integration/);
      expect(agentLines(result.stdout)).toEqual([]);
      expect(agentLines(result.stderr)).toEqual([]);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "creates no worker files and reports no worker with --workers 1",
    async () => {
      editConfig(repo, (config) => {
        config.run = { workers: 2 };
      });
      await printingTasks();

      const result = await finished(startWorkers(repo, ["--workers", "1", "--json"]));

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(report.workers).toBe(1);
      for (const id of TASKS) expect(taskOf(report, id).worker).toBeNull();
      expect(existsSync(workersDirectory(repo))).toBe(false);
      expect(result.stderr).not.toContain("ari run:");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "creates no worker files and reports no worker with neither --workers nor run.workers",
    async () => {
      await printingTasks();

      const result = await finished(startWorkers(repo, ["--json"]));

      expect(result.exitCode).toBe(0);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(report.workers).toBe(1);
      for (const id of TASKS) expect(taskOf(report, id).worker).toBeNull();
      expect(existsSync(workersDirectory(repo))).toBe(false);
    },
    RUN_TIMEOUT_MS,
  );
});
