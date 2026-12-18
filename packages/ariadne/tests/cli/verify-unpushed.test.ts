import { describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  CONTRACT_CHANGED,
  changedAfterFinish,
  commitAllIn,
  configureCommitter,
  counterLines,
  countingCheck,
  DONE_FILE,
  docsTask,
  entryOf,
  findingsOf,
  finishedTask,
  forgeFinishedTask,
  SEED,
  sourceTask,
  verifyIn,
  withOrigin,
} from "../helpers/verify";

const repo = perTestRepo(() => seededRepo(SEED));

describe("ari verify without --base or --all", () => {
  test("verifies the commits that no remote-tracking ref holds in a clone of the finished task", async () => {
    const origin = await withOrigin(repo);
    const { finish, id } = await finishedTask(repo, sourceTask());
    await repo.git("push", "--quiet", "origin", "main");
    const clone = join(repo.parent, "clone");
    await repo.gitIn(repo.parent, "clone", "--quiet", origin, clone);
    await configureCommitter(repo, clone);
    forgeFinishedTask(clone, id, sourceTask());
    rmSync(join(clone, DONE_FILE));
    await commitAllIn(repo, clone, "rewrite the finished task");

    const { exitCode, report } = await verifyIn(repo, [], clone);
    const entry = entryOf(report, id);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ failed: [id], mode: "local", ref: null });
    expect(entry.problems).toContain(CONTRACT_CHANGED);
    expect(entry.problems).toContain(changedAfterFinish(finish, ["contractHash", "evidence"]));
    expect(entry.gates.find((gate) => gate.gate === "checks")).toMatchObject({
      current: false,
      details: ["works should pass but exited with 1"],
    });
  });

  test("verifies the first push of a branch without an upstream", async () => {
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { id } = await finishedTask(repo, sourceTask(), undefined, { "docs/outside.md": "outside the scope\n" });

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(1);
    expect(report).toMatchObject({ failed: [id], mode: "local", ref: null });
    expect(findingsOf(entryOf(report, id))).toContain("outside the scope: docs/outside.md");
  });

  test("does not re-check the upstream work that a branch was rebased onto", async () => {
    await withOrigin(repo);
    const counter = join(repo.parent, "counter");
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { id } = await finishedTask(repo, sourceTask());
    await repo.git("checkout", "--quiet", "main");
    await finishedTask(repo, docsTask({ checks: { works: { run: countingCheck(counter, "true") } } }), {});
    await repo.git("push", "--quiet", "origin", "main");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("rebase", "--quiet", "main");
    const ran = counterLines(counter);

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(0);
    expect(report.tasks.map((task) => [task.task, task.ok])).toEqual([[id, true]]);
    expect(counterLines(counter)).toBe(ran);
  });

  test("does not re-check the pushed work that a branch merged", async () => {
    await withOrigin(repo);
    const counter = join(repo.parent, "counter");
    await repo.git("checkout", "--quiet", "-b", "other");
    await finishedTask(repo, docsTask({ checks: { works: { run: countingCheck(counter, "true") } } }), {
      "docs/done.md": "done\n",
    });
    await repo.git("push", "--quiet", "origin", "other");
    await repo.git("checkout", "--quiet", "-b", "feature", "main");
    const { id } = await finishedTask(repo, sourceTask(), undefined, { "docs/outside.md": "outside the scope\n" });
    await repo.git("merge", "--quiet", "--no-edit", "origin/other");
    const ran = counterLines(counter);

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(1);
    expect(report.tasks.map((task) => [task.task, task.ok])).toEqual([[id, false]]);
    expect(findingsOf(entryOf(report, id))).toEqual(["outside the scope: docs/outside.md"]);
    expect(counterLines(counter)).toBe(ran);
  });

  test("verifies from the merge base when the pushed commits under the unpushed ones have no newest", async () => {
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "other");
    const other = await finishedTask(repo, docsTask(), { "docs/done.md": "done\n" });
    await repo.git("push", "--quiet", "origin", "other");
    await repo.git("checkout", "--quiet", "-b", "feature", "main");
    const { id } = await finishedTask(repo, sourceTask(), undefined, { "docs/outside.md": "outside the scope\n" });
    await repo.git("push", "--quiet", "origin", "feature");
    await repo.git("merge", "--quiet", "--no-edit", "origin/other");

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(1);
    expect(report.tasks.map((task) => [task.task, task.ok])).toEqual([
      [id, false],
      [other.id, true],
    ]);
    expect(findingsOf(entryOf(report, id))).toEqual(["outside the scope: docs/outside.md"]);
  });

  test("selects what it always selected when the repository has no remote-tracking ref", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask(), undefined, { "docs/outside.md": "outside the scope\n" });

    expect(await verifyIn(repo, [])).toMatchObject({
      exitCode: 0,
      report: { failed: [], mode: "local", ref: null, tasks: [] },
    });
  });
});
