import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { stateDirectory } from "../../src/services/store";
import { completeStage, next, showTask, startTask } from "../../src/services/workflow";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { type ContractFields, clock, readyContract } from "../helpers/tasks";

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
});

afterEach(() => {
  repo.dispose();
});

function fields(title: string, area: string): ContractFields {
  return {
    checks: { works: { run: `test -f src/${area}/done.txt` } },
    criteria: [{ checks: ["works"], id: "AC-1", text: `The ${area} change is done` }],
    scope: [`src/${area}/**`],
    title,
  };
}

describe("per-worktree state", () => {
  test("each worktree keeps its own active task", async () => {
    await readyContract(repo, fields("Alpha", "alpha"));
    await readyContract(repo, fields("Beta", "beta"));
    await repo.commitAll("tasks");
    const linked = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "side", linked);

    await startTask(repo.root, "alpha", { clock });
    await startTask(linked, "beta", { clock });

    await expect(startTask(repo.root, "beta", { clock })).rejects.toThrow(
      'Task "alpha" is already active in this worktree',
    );
    expect(await next(repo.root)).toMatchObject({ action: "continue", task: "alpha" });
    expect(await next(linked)).toMatchObject({ action: "continue", task: "beta" });
    expect(existsSync(join(repo.root, ".git", "ari", "active.json"))).toBe(true);
    expect(existsSync(join(repo.root, ".git", "worktrees", "linked", "ari", "active.json"))).toBe(true);

    await Bun.write(join(linked, "src", "beta", "done.txt"), "done\n");
    expect((await completeStage(linked, { clock })).outcome).toBe("done");

    expect(await next(linked)).toMatchObject({ action: "new", task: null });
    await expect(startTask(linked, "alpha", { clock })).rejects.toThrow(
      `Task "alpha" is already held by the worktree at ${repo.root}`,
    );
    expect(await next(repo.root)).toMatchObject({ action: "continue", task: "alpha" });
    expect((await showTask(repo.root, "alpha")).active).toBe(true);
    expect((await showTask(linked, "alpha")).active).toBe(false);
  });
});

describe("adoption", () => {
  test("a started task that no worktree holds is adopted without losing its progress", async () => {
    await readyContract(repo, fields("Alpha", "alpha"));
    await repo.commitAll("tasks");
    const started = await startTask(repo.root, "alpha", { clock });
    rmSync(join(await stateDirectory(repo.root), "active.json"));

    expect(await next(repo.root)).toMatchObject({ action: "start", commands: ["ari start alpha"], task: "alpha" });
    const adopted = await startTask(repo.root, "alpha", { clock });

    expect(adopted.task.record).toEqual(started.task.record);
    expect(await next(repo.root)).toMatchObject({ action: "continue", task: "alpha" });
    await Bun.write(join(repo.root, "src", "alpha", "done.txt"), "done\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });
});
