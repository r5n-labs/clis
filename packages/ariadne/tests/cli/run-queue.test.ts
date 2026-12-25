import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { TaskRecord } from "../../src/domain/types";
import { ariJson, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, NO_RETRIES } from "../helpers/run";
import {
  basicContract,
  branchHead,
  commitsOn,
  gitShim,
  leaseFiles,
  queueAgent,
  readLeaseFile,
  readyTasks,
  runAll,
  runDirectory,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function knowledgeHolding(worktree: string, text: string): string[] {
  const directory = join(worktree, ".ari", "knowledge");
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter((name) => readFileSync(join(directory, name), "utf8").includes(text));
}

describe("ari run --all", () => {
  test("runs every ready task in dependency order in its own worktree and integrates each in turn", async () => {
    const agent = queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b", { depends: ["a"] }), basicContract("c")]);
    const launch = await repo.git("rev-parse", "HEAD");
    const index = await repo.git("ls-files", "--stage");
    const shim = gitShim(repo);

    const result = await runAll(repo, { env: shimmedEnv(repo, shim) });

    expect(result.exitCode).toBe(0);
    const { report } = result;
    expect(report.state).toBe("finished");
    expect(report.tasks.map((task) => [task.id, task.outcome, task.changed])).toEqual([
      ["a", "integrated", true],
      ["c", "integrated", true],
      ["b", "integrated", true],
    ]);
    const commits = await commitsOn(repo, `${launch}..ari/integration`);
    expect(commits).toEqual(
      ["a", "c", "b"].map((id) => ({ body: `Ariadne task ${id} (basic), run ${report.run}.`, subject: id })),
    );
    const tip = await branchHead(repo);
    for (const [offset, id] of ["b", "c", "a"].entries()) {
      const commit = `${tip}~${offset}`;
      expect(await repo.git("show", `${commit}:${id}/file.txt`)).toBe("done");
      expect(JSON.parse(await repo.git("show", `${commit}:.ari/tasks/${id}.json`)).status).toBe("done");
      const files = await repo.git("diff-tree", "--no-commit-id", "--name-only", "-r", commit);
      expect(files.split("\n").sort()).toEqual([`.ari/tasks/${id}.json`, `${id}/file.txt`]);
    }
    expect(agent.turns()).toEqual(["a", "c", "b"].map((id) => ({ cwd: worktreeOf(repo, id), run: report.run })));

    expect((await repo.git("worktree", "list", "--porcelain")).match(/^worktree /gm)).toHaveLength(1);
    expect(await repo.git("branch", "--list", "ari/task/*")).toBe("");
    expect(leaseFiles(repo)).toEqual([]);
    expect(existsSync(join(runDirectory(repo), "lock.json"))).toBe(false);
    expect(await repo.git("rev-parse", "HEAD")).toBe(launch);
    expect(await repo.git("symbolic-ref", "HEAD")).toBe("refs/heads/main");
    expect(await repo.git("ls-files", "--stage")).toBe(index);
    expect(await repo.git("status", "--porcelain")).toBe("");

    const calls = shim.calls().map((call) => call.args);
    expect(calls.some((args) => /^(?:.* )?(?:push|fetch|pull)(?: |$)/.test(args))).toBe(false);
    expect(calls.some((args) => args.includes("--no-verify"))).toBe(false);
    expect(calls.some((args) => args.includes("worktree remove") && args.includes("--force"))).toBe(false);
    expect(calls.some((args) => args.includes("worktree remove"))).toBe(true);
  });
});

describe("tasks whose agent gives no result", () => {
  function failingFor(ids: string): string {
    return `case "$id" in ${ids}) exit 3 ;; esac; ${WRITE_OWN_FILE}`;
  }

  function noRetries(): void {
    editConfig(repo, (config) => {
      config.run = NO_RETRIES;
    });
  }

  test("goes on past one unavailable task, retries it after fresh tasks and blocks it after two runs", async () => {
    queueAgent(repo, failingFor("a"));
    noRetries();
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);

    const first = await runAll(repo);

    expect(first.exitCode).toBe(1);
    expect(first.report.state).toBe("finished");
    expect(first.report.reason).toBeNull();
    expect(taskOf(first.report, "a").outcome).toBe("unavailable");
    expect(taskOf(first.report, "a").reason).toContain(`logs/${first.report.run}/a-1.log`);
    expect(taskOf(first.report, "b").outcome).toBe("integrated");
    expect(readLeaseFile(repo, "a").unavailableRuns).toBe(1);

    await repo.git("merge", "--quiet", "--ff-only", "ari/integration");
    await readyTasks(repo, [basicContract("c")]);
    const second = await runAll(repo);

    expect(second.report.tasks.map((task) => task.id)).toEqual(["c", "a"]);
    const blocked = taskOf(second.report, "a");
    expect(blocked.outcome).toBe("blocked");
    expect(blocked.reason).toContain("unavailable in 2 runs in a row");
    expect(blocked.reason).toContain(`logs/${second.report.run}/a-1.log`);
    expect(blocked.action).toEqual({ command: 'ari approve a --answer "<answer>"', cwd: worktreeOf(repo, "a") });

    const worktree = worktreeOf(repo, "a");
    const answered = await ariJson<{ knowledgeId: string | null; status: string }>(
      repo,
      ["approve", "a", "--answer", "The agent answers again"],
      { cwd: worktree },
    );

    expect(answered).toMatchObject({ knowledgeId: null, status: "active" });
    expect(knowledgeHolding(worktree, "The agent answers again")).toEqual([]);
    const record = JSON.parse(readFileSync(join(worktree, ".ari", "tasks", "a.json"), "utf8")) as TaskRecord;
    expect(record.history.findLast((event) => event.type === "blocked")?.by).toBe("ari run");
    expect(record.notes.at(-1)).toMatchObject({ promoted: false, text: "The agent answers again" });
  });

  test("stops the queue when two tasks end unavailable in one run", async () => {
    queueAgent(repo, failingFor("a|b"));
    noRetries();
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b"), basicContract("c")]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    expect(result.report.tasks.map((task) => [task.id, task.outcome])).toEqual([
      ["a", "unavailable"],
      ["b", "unavailable"],
    ]);
    expect(result.report.reason).toContain("Two tasks ended unavailable");
  });

  test("stops at the second unavailable task of a run instead of blocking every task an outage hit twice", async () => {
    queueAgent(repo, failingFor("a|b"));
    noRetries();
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);
    const first = await runAll(repo);
    expect(first.report.tasks.map((task) => task.outcome)).toEqual(["unavailable", "unavailable"]);

    const second = await runAll(repo);

    expect(second.exitCode).toBe(1);
    expect(second.report.state).toBe("finished");
    expect(second.report.tasks.map((task) => [task.id, task.outcome])).toEqual([
      ["a", "blocked"],
      ["b", "unavailable"],
    ]);
    expect(second.report.reason).toContain("Two tasks ended unavailable");
    expect(readLeaseFile(repo, "b").unavailableRuns).toBe(2);
  });

  test("stops the queue when the agent cannot start, without counting it against the task", async () => {
    editConfig(repo, (config) => {
      config.agents = { missing: { command: ["ari-test-missing-agent", "{prompt}"] } };
      config.routing = { default: "missing" };
    });
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    expect(result.report.tasks.map((task) => [task.id, task.outcome])).toEqual([["a", "unavailable"]]);
    expect(result.report.reason).toContain("could not start");
    expect(readLeaseFile(repo, "a").unavailableRuns).toBe(0);
  });
});

describe("the sleep pass and an agent's own ari done", () => {
  test("never runs, inside a run or outside one", async () => {
    const fields = basicContract("a", { scope: ["a/**"] });
    await startedTask(repo, fields);
    repo.write("a/file.txt", "done\n");

    const inside = await ariJson<{ outcome: string }>(repo, ["done"], { env: { ARI_RUN: "20261209T000000000Z" } });

    expect(inside.outcome).toBe("done");
    expect(Object.keys(inside)).not.toContain("sleep");
    await repo.commitAll("finish a");
    await startedTask(repo, basicContract("b"));
    repo.write("b/file.txt", "done\n");
    const outside = await ariJson<{ outcome: string }>(repo, ["done"]);
    expect(outside.outcome).toBe("done");
    expect(Object.keys(outside)).not.toContain("sleep");
    expect(existsSync(join(repo.root, ".git", "ari", "sleep"))).toBe(false);
  });
});
