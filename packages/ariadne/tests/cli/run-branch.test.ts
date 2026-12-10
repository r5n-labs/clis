import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ari, ariJson } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import {
  basicContract,
  branchHead,
  queueAgent,
  readyTasks,
  runAll,
  runAllRefused,
  runDirectory,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";
import { contractText } from "../helpers/tasks";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

async function prepared(): Promise<string> {
  queueAgent(repo, WRITE_OWN_FILE);
  return repo.commitAll("agent");
}

async function snapshot(): Promise<{ refs: string; worktrees: string; run: string[] }> {
  const directory = runDirectory(repo);
  return {
    refs: await repo.git("for-each-ref", "--format=%(refname) %(objectname)"),
    run: existsSync(directory) ? readdirSync(directory, { recursive: true }).map(String).sort() : [],
    worktrees: await repo.git("worktree", "list", "--porcelain"),
  };
}

describe("the start rule of ari run --all", () => {
  test("creates the branch at the launch HEAD, fast-forwards it and uses one that is ahead", async () => {
    const head = await prepared();

    const created = await runAll(repo);
    expect(created.exitCode).toBe(0);
    expect(created.report).toMatchObject({ diverged: false, tip: head });
    expect(await branchHead(repo)).toBe(head);

    const moved = await repo.commitAll("more work");
    const forwarded = await runAll(repo);
    expect(forwarded.report.tip).toBe(moved);
    expect(await branchHead(repo)).toBe(moved);

    await readyTasks(repo, [basicContract("a")]);
    await repo.git("branch", "--force", "ari/integration", "HEAD");
    rmSync(join(runDirectory(repo), "branch.json"));
    await repo.git("reset", "--quiet", "--hard", "HEAD~1");
    const ahead = await branchHead(repo);
    const used = await runAll(repo);
    expect(used.report.tasks.map((task) => [task.id, task.outcome])).toEqual([["a", "integrated"]]);
    expect(await repo.git("rev-parse", "ari/integration~1")).toBe(ahead);
  });

  test("moves a squash-merged branch to HEAD with a backup and keeps one that diverged otherwise", async () => {
    await prepared();
    await readyTasks(repo, [basicContract("a")]);
    const first = await runAll(repo);
    expect(first.exitCode).toBe(0);
    const old = await branchHead(repo);
    await repo.git("merge", "--quiet", "--squash", "ari/integration");
    await repo.git("commit", "--quiet", "--message", "squash the run");
    const squashed = await repo.git("rev-parse", "HEAD");

    const second = await runAll(repo);

    expect(second.report).toMatchObject({ diverged: false, tip: squashed });
    expect(await branchHead(repo)).toBe(squashed);
    expect(await repo.git("rev-parse", `refs/ari/backup/${second.report.run}`)).toBe(old);

    await readyTasks(repo, [basicContract("b")]);
    const third = await runAll(repo);
    expect(third.exitCode).toBe(0);
    const integrated = await branchHead(repo);
    await repo.git("reset", "--quiet", "--hard", "HEAD~1");
    await repo.commitAll("unrelated work");

    const fourth = await runAll(repo);

    expect(fourth.report).toMatchObject({ diverged: true, tip: integrated });
    expect(await branchHead(repo)).toBe(integrated);
  });
});

describe("refusals of the integration branch", () => {
  test("refuses a branch checked out in a worktree and the launch branch, changing nothing", async () => {
    await prepared();
    await runAll(repo);
    const other = join(repo.parent, "other");
    await repo.git("worktree", "add", "--quiet", other, "ari/integration");
    const before = await snapshot();

    const held = await runAllRefused(repo);

    expect(held.exitCode).toBe(1);
    expect(held.error._tag).toBe("RunBranchUnusable");
    expect(held.error.message).toContain(other);
    expect(await snapshot()).toEqual(before);

    await repo.git("worktree", "remove", other);
    editConfig(repo, (config) => {
      config.run = { branch: "main" };
    });
    await repo.commitAll("queue on main");
    const launch = await snapshot();
    const own = await runAllRefused(repo);
    expect(own.exitCode).toBe(1);
    expect(own.error._tag).toBe("RunBranchUnusable");
    expect(await snapshot()).toEqual(launch);
  });

  test("leaves info/exclude and the run directory alone in a fresh clone it refuses", async () => {
    await prepared();
    await repo.git("branch", "ari/integration");
    const other = join(repo.parent, "other");
    await repo.git("worktree", "add", "--quiet", other, "ari/integration");
    const exclude = join(repo.root, ".git", "info", "exclude");
    const before = existsSync(exclude) ? readFileSync(exclude, "utf8") : null;

    const refused = await runAllRefused(repo);

    expect(refused.error._tag).toBe("RunBranchUnusable");
    expect(existsSync(exclude) ? readFileSync(exclude, "utf8") : null).toBe(before);
    expect(existsSync(runDirectory(repo))).toBe(false);
  });

  test("refuses a branch that moved outside ari until it is moved back", async () => {
    await prepared();
    await runAll(repo);
    const left = await branchHead(repo);
    const other = join(repo.parent, "other");
    await repo.git("worktree", "add", "--quiet", other, "ari/integration");
    await repo.gitIn(other, "commit", "--quiet", "--allow-empty", "--message", "outside ari");
    await repo.git("worktree", "remove", other);

    const refused = await runAllRefused(repo);

    expect(refused.exitCode).toBe(1);
    expect(refused.error._tag).toBe("RunBranchUnusable");
    expect(refused.error.message).toContain(left);
    expect(refused.error.hint).toContain("branch.json");

    await repo.git("update-ref", "refs/heads/ari/integration", left);
    expect((await runAll(repo)).exitCode).toBe(0);
  });

  test("uses run.branch and rejects names that git or ari refuse", async () => {
    await prepared();
    editConfig(repo, (config) => {
      config.run = { branch: "work/queue" };
    });
    await repo.commitAll("queue branch");
    await readyTasks(repo, [basicContract("a")]);

    const used = await runAll(repo);

    expect(used.report.branch).toBe("work/queue");
    expect(await repo.git("log", "-1", "--format=%s", "refs/heads/work/queue")).toBe("a");
    expect(await repo.git("branch", "--list", "ari/integration")).toBe("");

    for (const name of ["bad..name", "ari/task/x"]) {
      editConfig(repo, (config) => {
        config.run = { branch: name };
      });
      const invalid = await runAllRefused(repo);
      expect(invalid.exitCode).toBe(1);
      expect(invalid.error.message).toContain("run.branch");
    }
  });
});

describe("tasks that the run does not start", () => {
  test("lists ready tasks missing from the branch under notOnBranch and drafts under drafts", async () => {
    await prepared();
    await readyTasks(repo, [basicContract("a")]);
    const draft = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Tip draft"]);
    repo.write(draft.contractPath, contractText(basicContract(draft.id)));
    await repo.commitAll("a draft at the tip");
    expect((await runAll(repo)).exitCode).toBe(0);
    await repo.commitAll("diverge");
    await readyTasks(repo, [basicContract("late")]);
    const loose = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", "Loose"]);
    repo.write(loose.contractPath, contractText(basicContract(loose.id)));
    const ready = await ari(repo, ["task", loose.id, "--ready"]);
    expect(ready.stdout).toContain(
      `'ari run --all' runs only committed tasks: commit .ari/tasks/${loose.id}.md and .ari/tasks/${loose.id}.json on this branch`,
    );

    const result = await runAll(repo);
    const text = await ari(repo, ["run", "--report"]);

    expect(result.report.diverged).toBe(true);
    expect([...result.report.notOnBranch].sort()).toEqual(["late", loose.id].sort());
    expect(text.stdout.split("\n")).toContain(
      "late is ready here but not on ari/integration: commit .ari/tasks/late.md and .ari/tasks/late.json, after merging ari/integration into your branch if it holds work you have not merged",
    );
    expect(result.report.drafts).toContainEqual({ id: draft.id, worktree: null });
    expect(result.report.tasks.map((task) => task.id)).not.toContain("late");
    expect(existsSync(worktreeOf(repo, "late"))).toBe(false);
    expect(existsSync(worktreeOf(repo, draft.id))).toBe(false);
  });

  test("never starts a draft that an agent files in its worktree", async () => {
    queueAgent(repo, `${WRITE_OWN_FILE}; if [ "$id" = a ]; then ari task --new "Filed by the agent" >/dev/null; fi`);
    await repo.commitAll("agent");
    await readyTasks(repo, [basicContract("a", { scope: ["a/**", ".ari/**"] })]);

    const result = await runAll(repo);

    expect(result.report.tasks.map((task) => task.id)).toEqual(["a"]);
    expect(result.report.drafts.map((draft) => draft.id)).toContain("filed-by-the-agent");
  });
});
