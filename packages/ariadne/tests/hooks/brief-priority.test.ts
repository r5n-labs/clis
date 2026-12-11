import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { ari } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import type { PriorityFields } from "../helpers/priority";
import { readyContract } from "../helpers/tasks";
import { activeTask, basicTask, doneTask } from "../memory/helpers";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n" }));

function marked(title: string, extra: Partial<PriorityFields>): PriorityFields {
  return { ...basicTask(title), ...extra };
}

async function taskLines(): Promise<string[]> {
  const result = await ari(repo, ["hook", "claude", "session-start"], {
    stdin: JSON.stringify({ cwd: repo.root, source: "startup" }),
  });
  expect(result.exitCode).toBe(0);
  const lines = result.stdout.split("\n");
  const start = lines.indexOf("Tasks:");
  const end = lines.indexOf("", start);
  return lines.slice(start + 1, end);
}

describe("the session brief with priorities", () => {
  test("lists active tasks first, then ready ones by effective priority, then dependency depth, then id", async () => {
    const base = await doneTask(repo, "Base finished", "src/base.txt");
    const active = await activeTask(repo, basicTask("Mmm active"));
    rmSync(join(repo.root, ".git/ari/active.json"));
    const deep = await readyContract(repo, basicTask("Aaa deep", { depends: [base] }));
    const shallow = await readyContract(repo, basicTask("Bbb shallow"));
    const prerequisite = await readyContract(repo, marked("Yyy prerequisite", { priority: "low" }));
    const high = await readyContract(repo, marked("Zzz high", { priority: "high" }));
    await readyContract(repo, marked("Critical waits", { depends: [prerequisite], priority: "critical" }));
    await repo.commitAll("tasks");

    expect(await taskLines()).toEqual([
      `- ${active}: Mmm active (basic, active)`,
      `- ${prerequisite}: Yyy prerequisite (basic, ready)`,
      `- ${high}: Zzz high (basic, ready)`,
      `- ${shallow}: Bbb shallow (basic, ready)`,
      `- ${deep}: Aaa deep (basic, ready)`,
    ]);
  });
});
