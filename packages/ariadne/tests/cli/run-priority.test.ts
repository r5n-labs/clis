import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { PriorityFields } from "../helpers/priority";
import {
  basicContract,
  queueAgent,
  readyTasks,
  runAll,
  taskOf,
  WRITE_OWN_FILE,
  worktreeOf,
} from "../helpers/run-queue";

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function prioritised(id: string, extra: Partial<PriorityFields>): PriorityFields {
  return { ...basicContract(id), ...extra };
}

describe("ari run --all with priorities", () => {
  test("picks fresh ready tasks by effective priority, then dependency depth, then id", async () => {
    const agent = queueAgent(repo, WRITE_OWN_FILE);
    await repo.commitAll("agent");
    await readyTasks(repo, [
      basicContract("a"),
      prioritised("b", { priority: "high" }),
      prioritised("c", { priority: "low" }),
      prioritised("d", { depends: ["c"], priority: "critical" }),
    ]);

    const result = await runAll(repo);

    expect(result.exitCode).toBe(0);
    expect(result.report.tasks.map((task) => [task.id, task.outcome])).toEqual([
      ["c", "integrated"],
      ["d", "integrated"],
      ["b", "integrated"],
      ["a", "integrated"],
    ]);
    expect(agent.turns().map((turn) => turn.cwd)).toEqual(["c", "d", "b", "a"].map((id) => worktreeOf(repo, id)));
  });

  test("a lease that goes on keeps its place before a fresh critical task", async () => {
    const marker = join(repo.parent, "a-blocked");
    queueAgent(
      repo,
      `if [ "$id" = a ] && [ ! -f '${marker}' ]; then touch '${marker}'; ari task a --block "Which API?"; exit 0; fi; ${WRITE_OWN_FILE}`,
    );
    await repo.commitAll("agent");
    await readyTasks(repo, [prioritised("a", { priority: "low" })]);

    const first = await runAll(repo);

    expect(taskOf(first.report, "a").outcome).toBe("blocked");
    const answered = await ari(repo, ["approve", "a", "--answer", "Use the new one"], { cwd: worktreeOf(repo, "a") });
    expect(answered.exitCode).toBe(0);
    await readyTasks(repo, [prioritised("z", { priority: "critical" })]);

    const second = await runAll(repo);

    expect(second.exitCode).toBe(0);
    expect(second.report.tasks.map((task) => [task.id, task.outcome])).toEqual([
      ["a", "integrated"],
      ["z", "integrated"],
    ]);
  });
});
