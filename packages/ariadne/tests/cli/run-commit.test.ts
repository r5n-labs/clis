import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  branchHead,
  gitShim,
  queueAgent,
  readyTasks,
  runAll,
  shimmedEnv,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const EXECUTABLE_MODE = 0o755;

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function preCommit(script: string): string {
  const hooks = join(repo.root, ".git", "hooks");
  mkdirSync(hooks, { recursive: true });
  const path = join(hooks, "pre-commit");
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, EXECUTABLE_MODE);
  return path;
}

async function forkOf(id: string): Promise<string> {
  return repo.git("merge-base", `ari/task/${id}`, "ari/integration");
}

describe("ari's commit of a done task", () => {
  test("leaves a task whose hook refuses in integration after one commit, and integrates it once the hook is gone", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a")]);
    const hook = preCommit("echo 'refused by hook'\nexit 1");
    const shim = gitShim(repo);
    const launch = await repo.git("rev-parse", "HEAD");

    const refused = await runAll(repo, { env: shimmedEnv(repo, shim) });

    expect(refused.exitCode).toBe(1);
    const task = taskOf(refused.report, "a");
    expect(task.outcome).toBe("integration");
    expect(task.reason).toContain("refused by hook");
    expect(await repo.git("rev-list", "--count", `${await forkOf("a")}..ari/task/a`)).toBe("0");
    expect(await branchHead(repo)).toBe(launch);
    const commits = shim
      .calls()
      .filter((call) => call.cwd === worktreeOf(repo, "a") && /(^| )commit( |$)/.test(call.args));
    expect(commits).toHaveLength(1);

    rmSync(hook);
    const next = await runAll(repo);

    expect(next.exitCode).toBe(0);
    expect(taskOf(next.report, "a").outcome).toBe("integrated");
    expect(await repo.git("log", "-1", "--format=%s", "ari/integration")).toBe("a");
  });

  test("checks the committed tree again when a hook rewrote a staged file", async () => {
    const log = join(repo.parent, "checks.log");
    queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [
      basicContract("a", { checks: { exists: { run: `ls a/file.txt && echo check >> '${log}'` } } }),
    ]);
    preCommit(`echo formatted >> a/file.txt && git add a/file.txt && echo commit >> '${log}'`);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    expect(taskOf(result.report, "a").outcome).toBe("integrated");
    const lines = readFileSync(log, "utf8").trim().split("\n");
    expect(lines.lastIndexOf("check")).toBeGreaterThan(lines.indexOf("commit"));
    expect(await repo.git("show", "ari/integration:a/file.txt")).toBe("done\nformatted");
  });

  test("re-verifies a task whose agent kept editing after its own ari done", async () => {
    queueAgent(repo, `${WRITE_OWN_FILE} && ari done >/dev/null 2>&1; echo broken > "$id/file.txt"`);
    await repo.commitAll("agent");
    await readyTasks(repo, [
      basicContract("a", {
        checks: { holds: { run: "grep -q done a/file.txt" } },
        criteria: [{ checks: ["holds"], id: "AC-1", text: "a/file.txt says done" }],
      }),
    ]);
    const launch = await repo.git("rev-parse", "HEAD");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    const task = taskOf(result.report, "a");
    expect(task.outcome).toBe("integration");
    expect(task.reason).toContain("holds");
    expect(await branchHead(repo)).toBe(launch);
  });

  test("leaves a task with a stale index.lock in integration and integrates the others", async () => {
    queueAgent(repo, `${WRITE_OWN_FILE}; if [ "$id" = a ]; then : > "$(git rev-parse --git-dir)/index.lock"; fi`);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a"), basicContract("b")]);
    const launch = await repo.git("rev-parse", "HEAD");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(1);
    const task = taskOf(result.report, "a");
    expect(task.outcome).toBe("integration");
    expect(task.reason).toContain("index.lock");
    expect(taskOf(result.report, "b").outcome).toBe("integrated");
    expect(await repo.git("log", "--format=%s", `${launch}..ari/integration`)).toBe("b");
  });

  test("integrates a task that changed nothing outside .ari with one commit of its record", async () => {
    queueAgent(repo, "true");
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a", { checks: { exists: { run: "true" } } })]);
    const launch = await repo.git("rev-parse", "HEAD");

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    expect(taskOf(result.report, "a")).toMatchObject({ changed: false, outcome: "integrated" });
    expect(await repo.git("rev-list", "--count", `${launch}..ari/integration`)).toBe("1");
    expect(await repo.git("diff-tree", "--no-commit-id", "--name-only", "-r", "ari/integration")).toBe(
      ".ari/tasks/a.json",
    );
  });
});

describe("ari scope --staged and ari's own commit", () => {
  test("accepts ari's done commit under requireTask and still refuses other commits without a task", async () => {
    queueAgent(repo, WRITE_OWN_FILE);
    editConfig(repo, (config) => {
      config.requireTask = true;
    });
    await repo.commitAll("agent and requireTask");
    await readyTasks(repo, [basicContract("a")]);
    const installed = await ari(repo, ["install", "--git-hooks", "--yes"]);
    expect(installed.exitCode).toBe(0);
    if ((await repo.git("status", "--porcelain")).length > 0) {
      await repo.git("add", "--all");
      await repo.git("commit", "--quiet", "--no-verify", "--message", "install the git hooks");
    }

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    expect(taskOf(result.report, "a").outcome).toBe("integrated");

    repo.write(".ari/tasks/a.json", await repo.git("show", "ari/integration:.ari/tasks/a.json"));
    repo.write("outside.txt", "outside the scope\n");
    await repo.git("add", ".ari/tasks/a.json", "outside.txt");
    const mixed = await ari(repo, ["scope", "--staged", "--json"]);
    expect(mixed.exitCode).toBe(1);
    await expect(repo.git("commit", "--quiet", "--message", "sneak a file in")).rejects.toThrow();

    await repo.git("reset", "--quiet");
    await repo.git("add", "outside.txt");
    await expect(repo.git("commit", "--quiet", "--message", "no task")).rejects.toThrow();
  });
});
