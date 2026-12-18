import { describe, expect, test } from "bun:test";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnAri } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import { appendingNotifier, notifyEvents, runEvents, setNotify } from "../helpers/run-notify";
import {
  basicContract,
  gitShim,
  type QueueReport,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
} from "../helpers/run-queue";
import { newestReport, waitFor } from "../helpers/workers";

const RUN_TIMEOUT_MS = 240_000;
const LONG_POLLS = 2400;
const POLL_SECONDS = 0.1;
const VERIFY_SECONDS = 5;
const SIGINT_EXIT = 130;
const SIGTERM_EXIT = 143;

type Supervisor = Bun.Subprocess<"ignore", "pipe", "pipe">;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function file(name: string): string {
  return join(repo.parent, name);
}

function drained(run: Supervisor): Promise<[string, string]> {
  return Promise.all([new Response(run.stdout).text(), new Response(run.stderr).text()]);
}

function interruptedReport(): QueueReport {
  const report = newestReport(repo);
  if (report === null) throw new Error("the interrupted run left no report");
  expect(report.state).toBe("interrupted");
  return report;
}

function siblingAgent(release: string): void {
  queueAgent(
    repo,
    `case "$id" in s) trap '' TERM; : > '${siblingStarted()}'; until [ -e '${release}' ]; do sleep ${POLL_SECONDS}; done ;; esac; ${WRITE_OWN_FILE}`,
  );
}

function siblingStarted(): string {
  return file("s-started");
}

describe("an interrupt records nothing that it caused", () => {
  test(
    "a SIGTERM while the supervisor re-verifies a rebased task leaves its lease as it was, and the next run integrates it",
    async () => {
      const verifying = file("verifying");
      const release = file("release-b");
      queueAgent(
        repo,
        [
          'case "$id" in',
          `  b) trap '' TERM; until [ -e '${release}' ]; do sleep ${POLL_SECONDS}; done ;;`,
          `  a) until git cat-file -e refs/heads/ari/integration:c/file.txt 2>/dev/null; do sleep ${POLL_SECONDS}; done ;;`,
          "esac",
          WRITE_OWN_FILE,
        ].join("\n"),
      );
      await repo.commitAll("agent");
      const check = `if [ -e c/file.txt ]; then : > '${verifying}'; sleep ${VERIFY_SECONDS}; fi; ls a/file.txt`;
      await readyTasks(repo, [
        basicContract("a", { checks: { exists: { run: check } } }),
        basicContract("b"),
        basicContract("c"),
      ]);
      const run = spawnAri(repo, ["run", "--all", "--workers", "3", "--json"]);
      const output = drained(run);

      await waitFor(() => existsSync(verifying), "a's re-verification on the combined tree", LONG_POLLS);
      run.kill("SIGTERM");

      expect(await run.exited).toBe(SIGTERM_EXIT);
      await output;
      expect(readLeaseFile(repo, "a")).toMatchObject({ reason: null, state: "integration", step: "verify" });
      expect(interruptedReport().tasks.some((task) => task.id === "a" && task.reason !== null)).toBe(false);

      rmSync(verifying);
      writeFileSync(release, "");
      const next = await runAll(repo, { args: ["--workers", "3"] });

      expect(existsSync(verifying)).toBe(true);
      expect(taskOf(next.report, "a").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a SIGTERM during a slow run.setup records no setup failure, and the next run starts the task afresh",
    async () => {
      const setting = file("setting-up");
      const slow = file("slow-setup");
      const release = file("release-s");
      writeFileSync(slow, "");
      siblingAgent(release);
      const setup = `if [ "$(basename "$PWD")" = t ]; then : > '${setting}'; while [ -e '${slow}' ]; do sleep ${POLL_SECONDS}; done; fi`;
      editConfig(repo, (config) => {
        config.run = { setup: [["sh", "-c", setup]] };
      });
      await repo.commitAll("agent and setup");
      await readyTasks(repo, [basicContract("s"), basicContract("t")]);
      const run = spawnAri(repo, ["run", "--all", "--workers", "2", "--json"]);
      const output = drained(run);

      await waitFor(
        () => existsSync(setting) && existsSync(siblingStarted()),
        "s's agent and t's slow setup",
        LONG_POLLS,
      );
      run.kill("SIGTERM");

      expect(await run.exited).toBe(SIGTERM_EXIT);
      await output;
      expect(taskOf(interruptedReport(), "t").outcome).toBe("running");
      expect(readLeaseFile(repo, "t").state).toBe("creating");

      rmSync(slow);
      writeFileSync(release, "");
      const next = await runAll(repo, { args: ["--workers", "2"] });

      expect(next.report.recovered).toContainEqual(expect.objectContaining({ id: "t", kind: "creating-removed" }));
      expect(taskOf(next.report, "t").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a SIGINT to the whole process group while a task worktree is added records nothing and sends no run event",
    async () => {
      const adding = file("adding-t");
      const hold = file("hold-add");
      const release = file("release-s");
      writeFileSync(hold, "");
      siblingAgent(release);
      setNotify(repo, { command: appendingNotifier(repo) });
      await repo.commitAll("agent and notify");
      await readyTasks(repo, [basicContract("s"), basicContract("t")]);
      const shim = gitShim(repo, {
        hold: { args: "worktree add --quiet -b ari/task/t ", cwd: repo.root, flag: hold, marker: adding },
      });
      const run = spawnAri(repo, ["run", "--all", "--workers", "2", "--json"], {
        detached: true,
        env: shimmedEnv(repo, shim),
      });
      const output = drained(run);

      await waitFor(
        () => existsSync(adding) && existsSync(siblingStarted()),
        "s's agent and t's worktree add",
        LONG_POLLS,
      );
      process.kill(-run.pid, "SIGINT");

      expect(await run.exited).toBe(SIGINT_EXIT);
      await output;
      rmSync(hold);
      expect(taskOf(interruptedReport(), "t").outcome).toBe("running");
      expect(readLeaseFile(repo, "t").state).toBe("creating");
      expect(runEvents(notifyEvents(repo))).toEqual([]);

      writeFileSync(release, "");
      const next = await runAll(repo, { args: ["--workers", "2"] });

      expect(taskOf(next.report, "t").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );
});
