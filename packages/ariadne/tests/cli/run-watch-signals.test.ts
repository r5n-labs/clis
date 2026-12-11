import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { alive } from "../helpers/process";
import { editConfig } from "../helpers/run";
import { basicContract, queueAgent, readyTasks, WRITE_OWN_FILE } from "../helpers/run-queue";
import { IDLE_PREFIX, reportCount, startWatch } from "../helpers/run-watch";
import { fixtureFile, newestReport, waitFor, workersAgent } from "../helpers/workers";

type WatchDocument = {
  watch: { passes: string[]; startedAt: string; endedAt: string; reason: string };
  report: { run: string; state: string; reason: string | null } | null;
};

const INTERVAL = ["--interval", "5"];
const WATCH_TIMEOUT_MS = 120_000;
const SIGNALS = [
  { code: 130, name: "SIGINT" },
  { code: 143, name: "SIGTERM" },
  { code: 129, name: "SIGHUP" },
] as const;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function pidIn(name: string): number {
  return Number(readFileSync(fixtureFile(repo, name), "utf8").trim());
}

describe("signals to ari run --all --watch", () => {
  test.each(SIGNALS)(
    "$name between passes cancels the wait and exits $code without a result document",
    async ({ code, name }) => {
      queueAgent(repo, WRITE_OWN_FILE);
      await repo.commitAll("agent");
      const watch = startWatch(repo, [...INTERVAL, "--json"]);
      await watch.waitForStderr(IDLE_PREFIX);

      watch.child.kill(name);
      const ended = await watch.ended();

      expect(ended.exitCode).toBe(code);
      expect(ended.stdout).toBe("");
      expect(reportCount(repo)).toBe(1);
    },
    WATCH_TIMEOUT_MS,
  );

  test(
    "SIGTERM during a pass stops the pass, waits for it and exits 143 without a result document",
    async () => {
      workersAgent(
        repo,
        [
          `echo $PPID > "${fixtureFile(repo, "pass.pid")}"`,
          `echo $$ > "${fixtureFile(repo, "agent.pid")}"`,
          `await_file "${fixtureFile(repo, "never")}"`,
        ].join("\n"),
      );
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("slow")]);
      const watch = startWatch(repo, [...INTERVAL, "--json"]);
      await waitFor(() => existsSync(fixtureFile(repo, "agent.pid")), "the agent to start");
      const pass = pidIn("pass.pid");
      expect(alive(pass)).toBe(true);

      watch.child.kill("SIGTERM");
      const ended = await watch.ended();

      expect(ended.exitCode).toBe(143);
      expect(ended.stdout).toBe("");
      expect(alive(pass)).toBe(false);
      expect(alive(pidIn("agent.pid"))).toBe(false);
      expect(newestReport(repo)?.state).toBe("interrupted");
    },
    WATCH_TIMEOUT_MS,
  );
});

describe("the end of a watch without a signal", () => {
  test(
    "prints exactly one result document with the passes, why it ended and the last report",
    async () => {
      editConfig(repo, (config) => {
        config.agents = { missing: { command: ["ari-test-missing-agent", "{prompt}"] } };
        config.routing = { default: "missing" };
      });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a")]);
      const watch = startWatch(repo, [...INTERVAL, "--json"]);

      const ended = await watch.ended();

      expect(ended.exitCode).toBe(1);
      const document = JSON.parse(ended.stdout) as WatchDocument;
      expect(Object.keys(document).sort()).toEqual(["report", "watch"]);
      expect(document.watch.passes).toEqual([document.report?.run ?? ""]);
      expect(document.watch.reason).toStartWith("the queue stopped: ");
      expect(document.watch.reason).toContain("could not start");
      expect(document.report?.state).toBe("finished");
      expect(
        ended.stdout
          .trim()
          .split("\n")
          .filter((line) => line.startsWith("{")),
      ).toHaveLength(1);
    },
    WATCH_TIMEOUT_MS,
  );

  test(
    "renders the result as text outside JSON mode",
    async () => {
      editConfig(repo, (config) => {
        config.agents = { missing: { command: ["ari-test-missing-agent", "{prompt}"] } };
        config.routing = { default: "missing" };
      });
      await repo.commitAll("agent");
      await readyTasks(repo, [basicContract("a")]);
      const watch = startWatch(repo, INTERVAL);

      const ended = await watch.ended();

      expect(ended.exitCode).toBe(1);
      expect(ended.stdout).toStartWith("The watch ended after 1 reported pass(es): the queue stopped: ");
      expect(ended.stdout).toContain("a: unavailable");
    },
    WATCH_TIMEOUT_MS,
  );
});
