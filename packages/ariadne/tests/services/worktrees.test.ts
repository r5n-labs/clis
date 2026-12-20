import { describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { recordFile, stateDirectory, writeActive } from "../../src/services/store";
import { completeStage, next, showTask, startTask } from "../../src/services/workflow";
import { createRepo, perTestRepo } from "../helpers/git-repo";
import { AT, type ContractFields, clock, readyContract } from "../helpers/tasks";

const repo = perTestRepo(() => createRepo());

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

describe("pointers in other worktrees", () => {
  async function linkedWorktree(): Promise<string> {
    const linked = join(repo.parent, "linked");
    await repo.git("worktree", "add", "--quiet", "-b", "side", linked);
    return linked;
  }

  async function pointAt(worktree: string, id: string): Promise<void> {
    const state = await stateDirectory(worktree);
    mkdirSync(state, { recursive: true });
    writeActive(state, { since: AT, task: id });
  }

  test("a pointer on a task that is still ready there holds it against no other worktree", async () => {
    const alpha = await readyContract(repo, fields("Alpha", "alpha"));
    await repo.commitAll("tasks");
    const linked = await linkedWorktree();
    await pointAt(linked, alpha);

    expect(await next(repo.root)).toMatchObject({ action: "start", task: alpha });
    expect((await startTask(repo.root, alpha, { clock })).task.record.status).toBe("active");
    await expect(startTask(linked, alpha, { clock })).rejects.toThrow(
      `Task "${alpha}" is already held by the worktree at ${repo.root}`,
    );
  });

  test("a pointer on a task whose record cannot be read there still holds it", async () => {
    const alpha = await readyContract(repo, fields("Alpha", "alpha"));
    await repo.commitAll("tasks");
    const linked = await linkedWorktree();
    await pointAt(linked, alpha);
    rmSync(join(linked, recordFile(alpha)));

    await expect(startTask(repo.root, alpha, { clock })).rejects.toThrow(
      `Task "${alpha}" is already held by the worktree at ${linked}`,
    );
  });
});

describe("adoption", () => {
  test("a started task that no worktree holds is adopted without losing its progress", async () => {
    await readyContract(repo, fields("Alpha", "alpha"));
    await repo.commitAll("tasks");
    const started = await startTask(repo.root, "alpha", { clock });
    rmSync(join(await stateDirectory(repo.root), "active.json"));

    expect(await next(repo.root)).toMatchObject({
      action: "start",
      commands: ["ari task alpha --start"],
      task: "alpha",
    });
    const adopted = await startTask(repo.root, "alpha", { clock });

    expect(adopted.task.record).toEqual(started.task.record);
    expect(await next(repo.root)).toMatchObject({ action: "continue", task: "alpha" });
    await Bun.write(join(repo.root, "src", "alpha", "done.txt"), "done\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });
});
