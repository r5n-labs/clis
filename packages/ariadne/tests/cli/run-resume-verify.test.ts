import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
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

const RUN_TIMEOUT_MS = 120_000;
const AMEND_DATE = "2031-02-03T04:05:06Z";
const FIX = "a/fix.txt";

type Failed = { worktree: string; reason: string };

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function marker(name: string): string {
  return join(repo.parent, name);
}

async function failedReverification(requireTask = false): Promise<Failed> {
  const blocked = marker("a-blocked");
  queueAgent(
    repo,
    [
      'case "$id" in',
      `  a) if [ ! -e '${blocked}' ]; then : > '${blocked}'; ari task a --block "Which API?"; exit 0; fi; ${WRITE_OWN_FILE} ;;`,
      "  m) : ;;",
      "esac",
    ].join("\n"),
  );
  if (requireTask) {
    editConfig(repo, (config) => {
      config.requireTask = true;
    });
  }
  await repo.commitAll("agent");
  const passes = `test -e '${marker("passes")}' || test -e ${FIX}`;
  const check = `ls a/file.txt && { ! grep -q '"status": *"done"' .ari/tasks/m.json || ${passes}; }`;
  await readyTasks(repo, [
    basicContract("a", { checks: { exists: { run: check } } }),
    basicContract("m", { checks: { exists: { run: "true" } }, scope: ["m/**"] }),
  ]);
  const worktree = worktreeOf(repo, "a");
  const first = await runAll(repo);
  expect(taskOf(first.report, "a").outcome).toBe("blocked");
  expect(taskOf(first.report, "m").outcome).toBe("integrated");
  expect((await ari(repo, ["approve", "a", "--answer", "The new one"], { cwd: worktree })).exitCode).toBe(0);

  const second = await runAll(repo);

  const failed = taskOf(second.report, "a");
  expect(failed.outcome).toBe("integration");
  expect(failed.reason).toContain("the checks failed again on the combined tree");
  expect(failed.reason).toEndWith(
    `; if they pass when you reproduce them, retry with 'git commit --amend --no-edit' in ${worktree}`,
  );
  expect(readLeaseFile(repo, "a").step).toBe("verify");
  return { reason: failed.reason ?? "", worktree };
}

async function amend(worktree: string): Promise<void> {
  const before = await repo.gitIn(worktree, "rev-parse", "HEAD");
  const amended = await runProcess(["git", "commit", "--quiet", "--amend", "--no-edit"], {
    cwd: worktree,
    env: { ...repo.env, GIT_COMMITTER_DATE: AMEND_DATE },
  });
  expect(amended.exitCode).toBe(0);
  expect(await repo.gitIn(worktree, "rev-parse", "HEAD")).not.toBe(before);
}

describe("a task whose re-verification failed", () => {
  test(
    "is verified again and integrated after a person finds the checks passing and amends its commit",
    async () => {
      const { worktree } = await failedReverification();
      writeFileSync(marker("passes"), "");
      await amend(worktree);

      const third = await runAll(repo);

      expect(third.exitCode).toBe(0);
      expect(taskOf(third.report, "a").outcome).toBe("integrated");
      expect(await repo.git("show", "ari/integration:a/file.txt")).toBe("done");
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "stays in integration at step verify when its checks still fail after the amend",
    async () => {
      const { worktree } = await failedReverification();
      await amend(worktree);

      const third = await runAll(repo);

      const entry = taskOf(third.report, "a");
      expect(entry.outcome).toBe("integration");
      expect(entry.reason).toContain("the checks failed again on the combined tree");
      expect(readLeaseFile(repo, "a")).toMatchObject({ state: "integration", step: "verify" });
      expect(await repo.git("show", "ari/integration:.ari/tasks/a.json")).toContain('"status": "ready"');
    },
    RUN_TIMEOUT_MS,
  );

  test(
    "is integrated under requireTask after a person folds a fix into the task's commit as its reason says",
    async () => {
      const { reason, worktree } = await failedReverification(true);
      const old = await repo.git("rev-parse", "ari/integration");
      const head = await repo.gitIn(worktree, "rev-parse", "HEAD");
      expect(reason).toContain(
        `fix it there and fold the fix into the task's own commit, because requireTask counts a later commit as uncovered: stage it, then run 'git reset --soft ${old}' and 'git commit -C ${head}' there, then run 'ari run --all' again`,
      );

      writeFileSync(join(worktree, FIX), "fixed\n");
      await repo.gitIn(worktree, "add", FIX);
      await repo.gitIn(worktree, "reset", "--quiet", "--soft", old);
      const scoped = await ari(repo, ["scope", "--staged", "--json"], { cwd: worktree });
      expect(JSON.parse(scoped.stdout)).toMatchObject({ ok: true, outside: [], task: "a" });
      await repo.gitIn(worktree, "commit", "--quiet", "-C", head);

      const fixed = await runAll(repo);

      expect(taskOf(fixed.report, "a").outcome).toBe("integrated");
      expect(await repo.git("show", `ari/integration:${FIX}`)).toBe("fixed");
    },
    RUN_TIMEOUT_MS,
  );
});
