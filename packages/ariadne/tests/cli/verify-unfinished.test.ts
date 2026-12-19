import { describe, expect, test } from "bun:test";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { cloneOf, entryOf, findingsOf, LOCKED_FILE, SEED, sourceTask, verifyIn } from "../helpers/verify";

const OUTSIDE = "docs/readme.md";
const OUTSIDE_PROBLEM = `outside the scope: ${OUTSIDE}`;
const STRAY = "other/stray.txt";

const repo = perTestRepo(() => seededRepo(SEED));

describe("ari verify checks an active task that has no evidence yet", () => {
  test("fails a committed change outside its scope", async () => {
    const before = await repo.git("rev-parse", "HEAD");
    const id = await startedTask(repo, sourceTask());
    repo.write(OUTSIDE, "# Docs, changed outside the scope\n");
    await repo.commitAll("start the task and stray");

    for (const mode of [["--base", before], []]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id), mode.join(" ")).toMatchObject({ gates: [], ok: false, status: "active" });
      expect(entryOf(report, id).problems, mode.join(" ")).toContain(OUTSIDE_PROBLEM);
    }
  });

  test("fails an uncommitted change outside its scope", async () => {
    const id = await startedTask(repo, sourceTask());
    await repo.commitAll("start the task");
    repo.write(OUTSIDE, "# Docs, changed outside the scope\n");

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toEqual([OUTSIDE_PROBLEM]);
  });

  test("fails a change to a file that it locks", async () => {
    const id = await startedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    await repo.commitAll("start the task");
    repo.write(LOCKED_FILE, '{"changed":true}\n');

    const { exitCode, report } = await verifyIn(repo, []);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(`changed ${LOCKED_FILE}`);
  });

  test("passes a change inside its scope", async () => {
    const id = await startedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    await repo.commitAll("start the task");
    repo.write("src/work.txt", "work\n");

    const { exitCode, report } = await verifyIn(repo, []);
    const text = await ari(repo, ["verify"]);

    expect(exitCode).toBe(0);
    expect(entryOf(report, id)).toMatchObject({ gates: [], ok: true, problems: [] });
    expect(text.stdout.split("\n")).toContain(`ok ${id} (nothing to reproduce)`);
  });

  test("starts the window at its start commit when a rebase removed its base", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    repo.write("src/first.txt", "first\n");
    await repo.commitAll("earlier feature work");
    const id = await startedTask(repo, sourceTask());
    repo.write("src/work.txt", "work\n");
    await repo.commitAll("start the task and work");
    await repo.git("checkout", "--quiet", "main");
    repo.write(OUTSIDE, "# Docs, changed upstream\n");
    await repo.commitAll("upstream work");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("rebase", "--quiet", "main");
    const clone = await cloneOf(repo, "single", "--single-branch", "--branch", "feature");
    await repo.gitIn(clone, "fetch", "--quiet", "origin", "main:refs/remotes/origin/main");

    const inClone = await verifyIn(repo, ["--base", "origin/main"], clone);
    const here = await verifyIn(repo, ["--base", "main"]);
    repo.write(STRAY, "outside the scope\n");
    await repo.commitAll("stray outside the scope");
    const strayed = await verifyIn(repo, ["--base", "main"]);

    expect([inClone.exitCode, findingsOf(entryOf(inClone.report, id))]).toEqual([0, []]);
    expect([here.exitCode, findingsOf(entryOf(here.report, id))]).toEqual([0, []]);
    expect([strayed.exitCode, findingsOf(entryOf(strayed.report, id))]).toEqual([1, [`outside the scope: ${STRAY}`]]);
  });
});

test("ari verify keeps the scope-only gate list of a tdd task with a lock list whose red stage passed", async () => {
  const id = await startedTask(repo, sourceTask({ lock: [LOCKED_FILE], pack: "tdd" }));
  await expectOk(repo, ["done"]);
  repo.write("src/done.txt", "green\n");

  const { exitCode, report } = await verifyIn(repo, []);

  expect(exitCode).toBe(0);
  expect(entryOf(report, id)).toMatchObject({ ok: true, problems: [], stage: "red" });
  expect(entryOf(report, id).gates.map((gate) => gate.gate)).toEqual(["scope"]);
});
