import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { designWriter, editConfig, featureContract, NO_RETRIES, PASS_VERDICT, standInReviewer } from "../helpers/run";
import { basicContract, type QueueReport, readyTasks, runDirectory, taskOf, worktreeOf } from "../helpers/run-queue";
import { finished, fixtureFile, indexOf, starts, startWorkers, waitFor, workersAgent } from "../helpers/workers";

const RUN_TIMEOUT_MS = 120_000;
const UNAVAILABLE = ["a-unavailable", "c-unavailable"];
const REPORT_POLLS = 100;
const REPORT_POLL_MS = 100;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function reportedOutcomes(): Promise<Record<string, string>> {
  const shown = await ari(repo, ["run", "--report", "--json"]);
  if (shown.exitCode !== 0) return {};
  const report = JSON.parse(shown.stdout) as QueueReport;
  return Object.fromEntries(report.tasks.map((task) => [task.id, task.outcome]));
}

async function bothUnavailable(): Promise<void> {
  for (let poll = 0; poll < REPORT_POLLS; poll++) {
    const outcomes = await reportedOutcomes();
    if (UNAVAILABLE.every((id) => outcomes[id] === "unavailable")) return;
    await Bun.sleep(REPORT_POLL_MS);
  }
  throw new Error("ari run --report never showed both tasks unavailable");
}

describe("ari run --all --workers 2 with tasks that wait", () => {
  test(
    "frees the slot of a waiting or blocked task, goes on with the others and lists the dependants",
    async () => {
      workersAgent(
        repo,
        [
          "started",
          'case "$id" in',
          `  d) case "$1" in *"Current stage: design."*) ${designWriter('"$id"')} ;; *) write_own ;; esac ;;`,
          "  e) await_start g; write_own ;;",
          '  h) ari task h --block "Which API?" ;;',
          "  *) write_own ;;",
          "esac",
          "ended",
        ].join("\n"),
      );
      standInReviewer(repo, `echo '${PASS_VERDICT}'`);
      await repo.commitAll("agents");
      await readyTasks(repo, [
        featureContract({ scope: ["d/**"], title: "d" }),
        basicContract("e"),
        basicContract("f", { depends: ["d"] }),
        basicContract("g"),
        basicContract("h"),
      ]);

      const result = await finished(startWorkers(repo, ["--workers", "2", "--json"]));

      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(taskOf(report, "e").outcome).toBe("integrated");
      expect(taskOf(report, "g").outcome).toBe("integrated");
      expect(taskOf(report, "d")).toMatchObject({
        action: { command: "ari approve d", cwd: worktreeOf(repo, "d") },
        outcome: "waiting",
      });
      expect(taskOf(report, "h")).toMatchObject({
        action: { command: 'ari approve h --answer "<answer>"', cwd: worktreeOf(repo, "h") },
        outcome: "blocked",
      });
      expect(report.waitingOn).toEqual([{ dependsOn: ["d"], id: "f" }]);
      expect(indexOf(repo, "start", "g")).toBeGreaterThan(indexOf(repo, "end", "d"));
      expect(starts(repo, "f")).toHaveLength(0);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "stops new starts once two tasks are unavailable while a running task finishes and is integrated",
    async () => {
      workersAgent(
        repo,
        [
          "started",
          'case "$id" in',
          "  a-unavailable|c-unavailable) exit 3 ;;",
          `  b-slow) await_file "${fixtureFile(repo, "release")}" && write_own ;;`,
          "  *) write_own ;;",
          "esac",
          "ended",
        ].join("\n"),
      );
      editConfig(repo, (config) => {
        config.run = NO_RETRIES;
      });
      await repo.commitAll("agent");
      await readyTasks(
        repo,
        ["a-unavailable", "b-slow", "c-unavailable", "d-third"].map((id) => basicContract(id)),
      );

      const run = startWorkers(repo, ["--workers", "2", "--json"]);
      await waitFor(() => starts(repo, "c-unavailable").length === 1, "the second unavailable task to start");
      await bothUnavailable();
      writeFileSync(fixtureFile(repo, "release"), "");
      const result = await finished(run);

      expect(result.exitCode).toBe(1);
      const report = JSON.parse(result.stdout) as QueueReport;
      expect(report.reason).toContain("Two tasks ended unavailable");
      expect(taskOf(report, "b-slow").outcome).toBe("integrated");
      for (const id of UNAVAILABLE) expect(taskOf(report, id).outcome).toBe("unavailable");
      expect(report.tasks.some((task) => task.id === "d-third")).toBe(false);
      expect(starts(repo, "d-third")).toHaveLength(0);
      expect(existsSync(worktreeOf(repo, "d-third"))).toBe(false);
      expect(existsSync(join(runDirectory(repo), "tasks", "d-third.json"))).toBe(false);
      const record = JSON.parse(
        readFileSync(join(worktreeOf(repo, "a-unavailable"), ".ari", "tasks", "a-unavailable.json"), "utf8"),
      );
      expect(record).toMatchObject({ attempts: 0, lastFailure: null });
    },
    RUN_TIMEOUT_MS,
  );
});
