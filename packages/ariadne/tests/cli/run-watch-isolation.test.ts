import { describe, expect, test } from "bun:test";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { basicContract, queueAgent, readyTasks, WRITE_OWN_FILE } from "../helpers/run-queue";
import { allReports, IDLE_PREFIX, startWatch } from "../helpers/run-watch";

const WATCH_TIMEOUT_MS = 180_000;
const INTERVAL_SECONDS = 5;
const SIGTERM_EXIT = 143;
const PASS_SUMMARY = /^ari run: watch pass \d+: run \S+ (\w+), /;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

describe("a watch over a task worktree that cannot be read", () => {
  test(
    "keeps running with every pass finished while the broken task stays skipped and the other is integrated",
    async () => {
      queueAgent(repo, `case "$id" in a) echo '{' > .ari/config.json ;; *) ${WRITE_OWN_FILE} ;; esac`);
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a"), basicContract("b")]);
      const watch = startWatch(repo, ["--interval", String(INTERVAL_SECONDS), "--json"]);

      await watch.waitForStderr(IDLE_PREFIX);
      watch.child.kill("SIGTERM");
      const ended = await watch.ended();

      expect(ended.exitCode).toBe(SIGTERM_EXIT);
      expect(ended.stderr).not.toContain("passes in a row failed");
      const states = ended.stderr.split("\n").flatMap((line) => PASS_SUMMARY.exec(line)?.slice(1) ?? []);
      expect(states).toEqual(["finished", "finished"]);
      const reports = allReports(repo);
      const outcome = (index: number, id: string) => reports[index]?.tasks.find((task) => task.id === id)?.outcome;
      expect(reports.map((report) => report.state)).toEqual(["finished", "finished"]);
      expect(outcome(0, "b")).toBe("integrated");
      expect(outcome(1, "a")).toBe("skipped");
    },
    WATCH_TIMEOUT_MS,
  );
});
