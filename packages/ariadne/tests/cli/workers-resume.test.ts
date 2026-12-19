import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { listKnowledge } from "../../src/services/store";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { designWriter, editConfig, featureContract, NO_RETRIES, PASS_VERDICT, standInReviewer } from "../helpers/run";
import {
  basicContract,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";
import { addEntries, entry } from "../memory/helpers";

const RUN_TIMEOUT_MS = 120_000;
const WORKERS = ["--workers", "2"];
const KILL_WORKER = "kill -9 $PPID; exit 0";
const DUPLICATES = [
  entry({ created: "2026-01-01", id: "build-a", text: "The build uses Bun 1.4." }),
  entry({ created: "2026-02-01", id: "build-b", text: "the  build uses bun 1.4." }),
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

function onceFor(id: string, action: string): string {
  const done = marker(`${id}-once`);
  const first = `if [ "$id" = ${id} ] && [ ! -e '${done}' ]; then : > '${done}'; ${action}; exit 0; fi`;
  return `${first}; ${WRITE_OWN_FILE}`;
}

async function withAgent(script: string, ids: readonly string[]): Promise<void> {
  queueAgent(repo, script);
  await repo.commitAll("agent");
  await readyTasks(
    repo,
    ids.map((id) => basicContract(id)),
  );
}

function answerAction(id: string): { command: string; cwd: string } {
  return { command: `ari approve ${id} --answer "<answer>"`, cwd: worktreeOf(repo, id) };
}

async function sleepLedger(worktree: string): Promise<string[]> {
  const directory = await repo.gitIn(worktree, "rev-parse", "--path-format=absolute", "--git-path", "ari/sleep");
  return existsSync(directory) ? readdirSync(directory) : [];
}

function knowledgeStatuses(worktree: string): [string, string][] {
  return listKnowledge(worktree).map((item) => [item.id, item.status]);
}

describe("a worker that returns an error", () => {
  test(
    "leaves its task skipped with the worktree in the reason while the run goes on, and the next run resumes it",
    async () => {
      await withAgent(onceFor("k", "echo '{' > .ari/config.json"), ["k", "o"]);
      const worktree = worktreeOf(repo, "k");

      const first = await runAll(repo, { args: WORKERS });

      expect(taskOf(first.report, "o").outcome).toBe("integrated");
      const skipped = taskOf(first.report, "k");
      expect(skipped.outcome).toBe("skipped");
      expect(skipped.reason).toContain(`fix it in ${worktree}, and the next 'ari run --all' resumes the task`);
      await repo.gitIn(worktree, "checkout", "--", ".ari/config.json");

      const second = await runAll(repo, { args: WORKERS });

      expect(second.exitCode).toBe(0);
      expect(taskOf(second.report, "k").outcome).toBe("integrated");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "blocks a task whose turn left an embedded repository in the run after it was skipped",
    async () => {
      await withAgent(onceFor("k", "git init -q nested"), ["k", "o"]);

      const first = await runAll(repo, { args: WORKERS });

      expect(taskOf(first.report, "o").outcome).toBe("integrated");
      expect(taskOf(first.report, "k").outcome).toBe("skipped");
      expect(readLeaseFile(repo, "k").skippedRuns).toBe(1);

      const second = await runAll(repo, { args: WORKERS });

      const blocked = taskOf(second.report, "k");
      expect(blocked).toMatchObject({ action: answerAction("k"), outcome: "blocked" });
      expect(blocked.reason).toContain('Task "k" was skipped in 2 runs in a row');
    },
    RUN_TIMEOUT_MS,
  );
});

describe("a worker that dies after recovery can settle its task", () => {
  test(
    "reports a task that its agent blocked as blocked with the answer action",
    async () => {
      await withAgent(onceFor("w", `ari task w --block "Which API?"; ${KILL_WORKER}`), ["w", "o"]);

      const first = await runAll(repo, { args: WORKERS });

      expect(taskOf(first.report, "o").outcome).toBe("integrated");
      expect(taskOf(first.report, "w")).toMatchObject({
        action: answerAction("w"),
        outcome: "blocked",
        reason: "Which API?",
      });
      expect(readLeaseFile(repo, "w").state).toBe("blocked");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "reports a design that its agent's own ari done left waiting as waiting with the approval action",
    async () => {
      queueAgent(
        repo,
        `case "$1" in *"Current stage: design."*) ${designWriter('"$id"')}; ari done >/dev/null 2>&1; ${KILL_WORKER} ;; *) ${WRITE_OWN_FILE} ;; esac`,
      );
      standInReviewer(repo, `echo '${PASS_VERDICT}'`);
      await repo.commitAll("agents");
      await readyTasks(repo, [featureContract({ scope: ["w/**"], title: "w" })]);

      const first = await runAll(repo, { args: WORKERS });

      expect(taskOf(first.report, "w")).toMatchObject({
        action: { command: "ari approve w", cwd: worktreeOf(repo, "w") },
        outcome: "waiting",
      });
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "reports a task whose agent moved its branch behind the fork as skipped with the cause, never as integrated",
    async () => {
      await withAgent(onceFor("w", `git reset -q --hard HEAD~1; ${KILL_WORKER}`), ["w", "o"]);
      const worktree = worktreeOf(repo, "w");

      const first = await runAll(repo, { args: WORKERS });

      expect(first.report.recovered).not.toContainEqual(expect.objectContaining({ id: "w", kind: "cleaned-up" }));
      const entry = taskOf(first.report, "w");
      expect(entry.outcome).toBe("skipped");
      expect(entry.reason).toContain(`fix it in ${worktree}`);
      expect(readLeaseFile(repo, "w").state).toBe("skipped");
      expect(first.report.kept.map((kept) => kept.worktree)).toContain(worktree);
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "reports a task whose worktree was removed before the worker died as skipped without that worktree",
    async () => {
      const worktree = worktreeOf(repo, "w");
      await withAgent(onceFor("w", `rm -rf '${worktree}'; ${KILL_WORKER}`), ["w", "o"]);

      const first = await runAll(repo, { args: WORKERS });

      expect(taskOf(first.report, "o").outcome).toBe("integrated");
      expect(existsSync(worktree)).toBe(false);
      const entry = taskOf(first.report, "w");
      expect(entry).toMatchObject({ action: null, branch: "ari/task/w", design: null, outcome: "skipped" });
      expect(entry.reason).toContain("the worker for w exited");
      expect(entry.worktree).toBeNull();
    },
    RUN_TIMEOUT_MS,
  );
});

describe("ari run in a task worktree whose run is gone", () => {
  test(
    "takes the task over like a worker, without the sleep pass after done",
    async () => {
      editConfig(repo, (config) => {
        config.run = NO_RETRIES;
      });
      addEntries(repo, ...DUPLICATES);
      await withAgent(onceFor("t", "exit 3"), ["t"]);
      const worktree = worktreeOf(repo, "t");
      expect(taskOf((await runAll(repo)).report, "t").outcome).toBe("unavailable");

      const takeover = await ari(repo, ["run", "--json"], { cwd: worktree });

      expect(takeover.exitCode).toBe(0);
      expect(JSON.parse(takeover.stdout).outcome).toBe("done");
      expect(await sleepLedger(worktree)).toEqual([]);
      expect(knowledgeStatuses(worktree)).toEqual([
        ["build-a", "active"],
        ["build-b", "active"],
      ]);
      expect((await ari(repo, ["memory", "--sleep", "--json"], { cwd: worktree })).exitCode).toBe(0);
      expect(await sleepLedger(worktree)).not.toEqual([]);
      expect(knowledgeStatuses(worktree)).toEqual([
        ["build-a", "active"],
        ["build-b", "archived"],
      ]);
    },
    RUN_TIMEOUT_MS,
  );
});
