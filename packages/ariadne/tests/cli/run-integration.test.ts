import { describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { VerifyReport } from "../../src/services/verify";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { designWriter, featureContract, PASS_VERDICT, standInReviewer } from "../helpers/run";
import {
  basicContract,
  branchHead,
  queueAgent,
  readyTasks,
  runAll,
  runAllRefused,
  runDirectory,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

const AGENT_SCRIPT = `case "$1" in *"Current stage: design."*) ${designWriter('"$id"')} ;; *) ${WRITE_OWN_FILE} ;; esac`;

type Fixture = { launch: string };

async function waitingDesign(check: string): Promise<Fixture> {
  queueAgent(repo, AGENT_SCRIPT);
  standInReviewer(repo, `echo '${PASS_VERDICT}'`);
  await repo.commitAll("agents");
  await readyTasks(repo, [
    featureContract({ checks: { feature: { run: check } }, scope: ["d/**"], title: "d" }),
    basicContract("e"),
  ]);
  const launch = await repo.git("rev-parse", "HEAD");
  const first = await runAll(repo);
  expect(taskOf(first.report, "d")).toMatchObject({ outcome: "waiting", stage: "design" });
  expect(taskOf(first.report, "e").outcome).toBe("integrated");
  const approved = await ari(repo, ["approve", "d"], { cwd: worktreeOf(repo, "d") });
  expect(approved.exitCode).toBe(0);
  return { launch };
}

async function launchCommit(path: string, text: string): Promise<string> {
  await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
  repo.write(path, text);
  return repo.commitAll(`launch change to ${path}`);
}

async function rebaseInProgress(worktree: string): Promise<boolean> {
  const merge = await repo.gitIn(worktree, "rev-parse", "--git-path", "rebase-merge");
  const apply = await repo.gitIn(worktree, "rev-parse", "--git-path", "rebase-apply");
  return [merge, apply].some((path) => existsSync(join(worktree, path)) || existsSync(path));
}

describe("integrating a task onto a branch that moved", () => {
  test("hands a rebase conflict to a person and leaves the task branch as it was", async () => {
    await waitingDesign("ls d/file.txt");
    const tip = await launchCommit("d/file.txt", "launch\n");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    const task = taskOf(result.report, "d");
    expect(task.outcome).toBe("integration");
    expect(task.reason).toContain("d/file.txt");
    expect(task.reason).toContain("git rebase");
    const worktree = worktreeOf(repo, "d");
    expect(await rebaseInProgress(worktree)).toBe(false);
    expect(await repo.gitIn(worktree, "symbolic-ref", "HEAD")).toBe("refs/heads/ari/task/d");
    expect(await repo.git("rev-parse", "ari/task/d")).toBe(task.commit ?? "");
    expect(await repo.gitIn(worktree, "status", "--porcelain")).toBe("");
    expect(await branchHead(repo)).toBe(tip);
  });

  test("keeps a task whose check fails on the combined tree in integration, naming the check", async () => {
    await waitingDesign("test ! -e blocker.txt && ls d/file.txt");
    const tip = await launchCommit("blocker.txt", "blocks d\n");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    const task = taskOf(result.report, "d");
    expect(task.outcome).toBe("integration");
    expect(task.reason).toContain("feature");
    expect(task.reason).toContain(`ari verify --base ${tip}`);
    expect(task.action).toBeNull();
    expect(await branchHead(repo)).toBe(tip);
  });

  test("integrates a task whose combined-tree check failed once the branch brings the fix, without a new task commit", async () => {
    await waitingDesign("test ! -e blocker.txt && ls d/file.txt");
    await launchCommit("blocker.txt", "blocks d\n");
    const failed = await runAll(repo);
    expect(taskOf(failed.report, "d").outcome).toBe("integration");
    const head = await repo.git("rev-parse", "ari/task/d");

    await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
    await repo.git("rm", "--quiet", "blocker.txt");
    const fix = await repo.commitAll("remove the blocker");
    const integrated = await runAll(repo);

    expect(integrated.exitCode).toBe(0);
    expect(taskOf(integrated.report, "d").outcome).toBe("integrated");
    expect(await repo.git("rev-list", "--count", `${fix}..ari/integration`)).toBe("1");
    expect(await repo.git("show", "ari/integration:blocker.txt").catch(() => "missing")).toBe("missing");
    expect(await repo.git("log", "-1", "--format=%s", `${head}^`)).toBe("launch change to blocker.txt");
  });

  test("ends the run when the branch moves under a swap, refuses until branch.json goes, then verifies the rebased task", async () => {
    const marker = join(repo.parent, "moved");
    const move = [
      `if [ "$(git log -1 --format=%s)" = d ] && [ ! -e '${marker}' ]; then`,
      `  : > '${marker}'`,
      "  tip=$(git rev-parse refs/heads/ari/integration)",
      `  index='${join(repo.parent, "move.index")}'`,
      '  GIT_INDEX_FILE="$index" git read-tree "$tip"',
      "  blob=$(echo extra | git hash-object -w --stdin)",
      '  GIT_INDEX_FILE="$index" git update-index --add --cacheinfo "100644,$blob,d/extra.txt"',
      '  tree=$(GIT_INDEX_FILE="$index" git write-tree)',
      '  commit=$(git commit-tree "$tree" -p "$tip" -m "outside ari")',
      '  git update-ref refs/heads/ari/integration "$commit" "$tip"',
      "fi",
      "ls d/file.txt",
    ].join("\n");
    const { launch } = await waitingDesign(move);

    const raced = await runAll(repo);

    expect(raced.exitCode).toBe(1);
    expect(raced.report.state).toBe("failed");
    expect(taskOf(raced.report, "d").outcome).toBe("integration");
    const moved = await branchHead(repo);
    expect(await repo.git("log", "-1", "--format=%s", moved)).toBe("outside ari");
    expect(raced.report.reason).toContain("ari/integration");
    expect(raced.report.reason).toContain(moved);
    expect(raced.report.reason).toContain("branch.json");

    const refused = await runAllRefused(repo);
    expect(refused.error._tag).toBe("RunBranchUnusable");

    rmSync(join(runDirectory(repo), "branch.json"));
    const integrated = await runAll(repo);
    expect(integrated.exitCode).toBe(0);
    expect(taskOf(integrated.report, "d").outcome).toBe("integrated");

    const detached = join(repo.parent, "detached");
    await repo.git("worktree", "add", "--quiet", "--detach", detached, "ari/integration");
    const verified = await ari(repo, ["verify", "--base", launch, "--json"], { cwd: detached });
    const report = JSON.parse(verified.stdout) as VerifyReport;
    expect(verified.exitCode).toBe(0);
    expect(report.failed).toEqual([]);
    expect(report.tasks.map((task) => task.task).sort()).toEqual(["d", "e"]);
  });

  test("never commits for an agent that switched its worktree to another branch", async () => {
    queueAgent(repo, `git switch --quiet -c elsewhere; ${WRITE_OWN_FILE}`);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    const launch = await repo.git("rev-parse", "HEAD");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    const task = taskOf(result.report, "a");
    expect(task.outcome).toBe("integration");
    expect(task.reason).toContain("ari/task/a");
    expect(await repo.git("rev-list", "--count", `${launch}..elsewhere`)).toBe("0");
    expect(await repo.git("rev-list", "--count", `${launch}..ari/task/a`)).toBe("0");
    expect(await branchHead(repo)).toBe(launch);
  });
});
