import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { skippedReason } from "../../src/services/run-queue/actions";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  basicContract,
  gitShim,
  holdLeaseLock,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const RUN_TIMEOUT_MS = 120_000;
const HEAD_QUERY = "rev-parse --verify --quiet --end-of-options HEAD^{commit}";
const BRANCH_QUERY = "rev-parse --verify --quiet --end-of-options refs/heads/ari/integration^{commit}";
const REBASE = "rebase --quiet --onto";
const WORKTREE_LIST = "worktree list --porcelain -z";
const INTEGRATED_C = "refs/heads/ari/integration:c/file.txt";
const RECORD_AT_COMMIT = ":.ari/tasks/a.json";
const LOCK_MESSAGE = 'Another ari process is still changing the run lease of task "a"';
const NO_COMMIT = 1;
const UNEXPECTED_EXIT = 2;
const POLL_SECONDS = 0.1;
const WORKERS = ["--workers", "2"];
const MODES: [string, string[]][] = [
  ["one worker", []],
  ["--workers 2", WORKERS],
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function finishedMarker(): string {
  return join(repo.parent, "a-finished");
}

function checkRuns(log: string): number {
  return existsSync(log)
    ? readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line.length > 0).length
    : 0;
}

async function twoTasks(script = WRITE_OWN_FILE): Promise<void> {
  queueAgent(repo, script);
  await repo.commitAll("agent");
  await readyTasks(repo, [basicContract("a"), basicContract("b")]);
}

async function markingTasks(): Promise<void> {
  await twoTasks(`${WRITE_OWN_FILE}; if [ "$id" = a ]; then : > '${finishedMarker()}'; fi`);
}

describe("an expected error of one task", () => {
  test.each(MODES)(
    "skips only a task whose lease lock a live process holds when it starts, with %s",
    async (_, args) => {
      await twoTasks();
      const holder = holdLeaseLock(repo, "a");
      try {
        const result = await runAll(repo, { args });

        expect(result.report.state).toBe("finished");
        expect(result.report.reason).toBeNull();
        const a = taskOf(result.report, "a");
        expect(a).toMatchObject({ action: null, outcome: "skipped", worktree: null });
        expect(a.reason).toContain(LOCK_MESSAGE);
        expect(taskOf(result.report, "b").outcome).toBe("integrated");
      } finally {
        holder.kill();
      }
    },
    RUN_TIMEOUT_MS,
  );

  test.each(MODES)(
    "skips only a task whose integration throws, and the next run integrates it, with %s",
    async (_, args) => {
      await markingTasks();
      const worktree = worktreeOf(repo, "a");
      const shim = gitShim(repo, {
        answer: { args: HEAD_QUERY, cwd: worktree, exitCode: NO_COMMIT, when: finishedMarker() },
      });

      const first = await runAll(repo, { args, env: shimmedEnv(repo, shim) });

      expect(first.report.state).toBe("finished");
      const a = taskOf(first.report, "a");
      expect(a).toMatchObject({ action: null, outcome: "skipped", worktree });
      expect(a.reason).toBe(skippedReason(`HEAD names no commit in ${worktree}; Check the repository there`, worktree));
      expect(readLeaseFile(repo, "a")).toMatchObject({ action: null, state: "skipped" });
      expect(taskOf(first.report, "b").outcome).toBe("integrated");

      rmSync(finishedMarker());
      const second = await runAll(repo, { args });

      expect(second.report.state).toBe("finished");
      expect(second.report.recovered).toContainEqual(expect.objectContaining({ id: "a", kind: "committed" }));
      expect(taskOf(second.report, "a").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a git query that fails in one task worktree while it is integrated stops only that task, and the next run integrates it",
    async () => {
      await markingTasks();
      const worktree = worktreeOf(repo, "a");
      const shim = gitShim(repo, {
        answer: { args: RECORD_AT_COMMIT, cwd: worktree, exitCode: UNEXPECTED_EXIT, when: finishedMarker() },
      });

      const first = await runAll(repo, { env: shimmedEnv(repo, shim) });

      expect(first.report.state).toBe("finished");
      const a = taskOf(first.report, "a");
      expect(a.outcome).toBe("integration");
      expect(a.reason).toStartWith(`git show failed in ${worktree}: `);
      expect(a.reason).toContain(`with exit code ${UNEXPECTED_EXIT}`);
      expect(readLeaseFile(repo, "a")).toMatchObject({ state: "integration", step: "commit" });
      expect(taskOf(first.report, "b").outcome).toBe("integrated");

      rmSync(finishedMarker());
      const second = await runAll(repo);

      expect(taskOf(second.report, "a").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "a git failure after the rebase leaves the task due, and the next run verifies it again and integrates it",
    async () => {
      const rebased = join(repo.parent, "a-rebased");
      const checked = join(repo.parent, "a-checks.log");
      queueAgent(
        repo,
        [
          `if [ "$id" = a ]; then until git cat-file -e ${INTEGRATED_C} 2>/dev/null; do sleep ${POLL_SECONDS}; done; fi`,
          WRITE_OWN_FILE,
        ].join("\n"),
      );
      await repo.commitAll("agent");
      const check = `echo checked >> '${checked}'; ls a/file.txt`;
      await readyTasks(repo, [basicContract("a", { checks: { exists: { run: check } } }), basicContract("c")]);
      const shim = gitShim(repo, {
        answer: { args: BRANCH_QUERY, cwd: repo.root, exitCode: UNEXPECTED_EXIT, when: rebased },
        hold: { args: REBASE, cwd: worktreeOf(repo, "a"), flag: join(repo.parent, "never"), marker: rebased },
      });

      const first = await runAll(repo, { args: WORKERS, env: shimmedEnv(repo, shim) });

      expect(taskOf(first.report, "c").outcome).toBe("integrated");
      expect(readLeaseFile(repo, "a")).toMatchObject({ state: "integration", step: "verify" });
      expect(readLeaseFile(repo, "a").reason).toStartWith(`git rev-parse failed in ${repo.root}: `);
      const checksBefore = checkRuns(checked);

      rmSync(rebased);
      const second = await runAll(repo, { args: WORKERS });

      expect(taskOf(second.report, "a").outcome).toBe("integrated");
      expect(checkRuns(checked)).toBeGreaterThan(checksBefore);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "an error that is not an Exit still ends the run as RunFailed",
    async () => {
      await markingTasks();
      const shim = gitShim(repo, {
        answer: { args: WORKTREE_LIST, cwd: repo.root, exitCode: UNEXPECTED_EXIT, when: finishedMarker() },
      });

      const result = await runAll(repo, { env: shimmedEnv(repo, shim) });

      expect(result.exitCode).toBe(1);
      expect(result.report.state).toBe("failed");
      expect(result.report.reason).toStartWith(`ari run --all stopped: git ${WORKTREE_LIST} failed in ${repo.root}`);
      expect(result.report.reason).toContain(`with exit code ${UNEXPECTED_EXIT}`);
    },
    RUN_TIMEOUT_MS,
  );
});
