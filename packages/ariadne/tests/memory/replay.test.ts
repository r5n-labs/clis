import { beforeEach, describe, expect, test } from "bun:test";
import type { ReplayReport } from "../../src/services/replay";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { activeTask, addEntries, ari, ariJson, basicTask, entry, finishActive } from "./helpers";

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n", "docs/readme.md": "# Docs\n" }));
let source: string;
let docs: string;

beforeEach(async () => {
  source = await activeTask(
    repo,
    basicTask("Fix the source", {
      checks: {
        absent: { expect: "fail", run: "test -f src/never.txt" },
        proof: { expect: "regression", run: "test -f src/done.txt" },
      },
      criteria: [{ checks: ["proof"], id: "AC-1", text: "The proof passes" }],
    }),
  );
  repo.write("src/done.txt", "done\n");
  await finishActive(repo);
  docs = await activeTask(
    repo,
    basicTask("Write docs", { checks: { works: { run: "test -f docs/readme.md" } }, scope: ["docs/**"] }),
  );
  await finishActive(repo);
  addEntries(
    repo,
    entry({ id: "source-gotcha", kind: "gotcha", sources: [source], text: "The proof needs done.txt." }),
  );
  await repo.commitAll("finish tasks");
});

describe("ari verify --replay", () => {
  test("re-runs only the done tasks whose scope changed and reports the regressions with their knowledge", async () => {
    await repo.git("rm", "--quiet", "src/done.txt");
    await repo.commitAll("break the source");

    const { data, exitCode } = ariJson<ReplayReport>(repo, "verify", "--replay");

    expect(exitCode).toBe(1);
    expect(data.since).toBe("HEAD~1");
    expect(data.regressed).toEqual([source]);
    expect(data.tasks.map((task) => [task.task, task.ok, task.knowledge])).toEqual([
      [source, false, ["source-gotcha"]],
    ]);
    expect(data.tasks[0]?.checks.map((check) => [check.name, check.expect, check.ok])).toEqual([
      ["absent", "fail", true],
      ["proof", "pass", false],
    ]);
    expect(data.tasks).not.toContainEqual(expect.objectContaining({ task: docs }));
  });

  test("expects what the final gates required of a check, whatever the contract says about it", async () => {
    const id = await activeTask(
      repo,
      basicTask("Declare a failing check", {
        checks: { works: { expect: "fail", run: "test -f docs/readme.md" } },
        scope: ["docs/**"],
      }),
    );
    await finishActive(repo);
    const finished = await repo.commitAll("finish the task");
    repo.write("docs/guide.md", "# Guide\n");

    const { data, exitCode } = ariJson<ReplayReport>(repo, "verify", "--replay", "--since", finished);

    expect(exitCode).toBe(0);
    const task = data.tasks.find((candidate) => candidate.task === id);
    expect(task?.checks.map((check) => [check.name, check.expect, check.ok])).toEqual([["works", "pass", true]]);
  });

  test("passes when the affected tasks still pass, and fails on a reference that names no commit", async () => {
    repo.write("docs/guide.md", "# Guide\n");
    await repo.commitAll("more docs");

    const run = ari(repo, "verify", "--replay");
    expect(run.exitCode).toBe(0);
    expect(run.stdout).toBe(`Replayed 1 done tasks against HEAD~1 (1 changed files)\nok ${docs}\n`);

    const missing = ari(repo, "verify", "--replay", "--since", "no-such-ref");
    expect(missing.exitCode).toBe(1);
    expect(missing.stderr).toContain('"no-such-ref" does not name a commit');
  });
});
