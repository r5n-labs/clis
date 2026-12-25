import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHOICES } from "../helpers/approve-prompt";
import { expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { inPty } from "../helpers/pty";
import {
  DONE_FILE,
  docsTask,
  entryOf,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  type Verified,
  verifyIn,
  withOrigin,
} from "../helpers/verify";

type Merged = { docs: string; second: string; source: string; tree: string };

const PACKAGE_ROOT = join(import.meta.dir, "..", "..");
const APP = "src/app.txt";
const BUILD = "build/size.txt";
const OUTSIDE = "notes/stray.txt";
const FIXTURE_TIMEOUT_MS = 120_000;
const NOTE_AT = "2026-12-01T00:00:00.000Z";

const repo = perTestRepo(() => seededRepo(SEED));

function outcomes(report: Verified["report"]): Record<string, boolean> {
  return Object.fromEntries(report.tasks.map((task) => [task.task, task.ok]));
}

async function noteOnBranch(tree: string, id: string): Promise<void> {
  rewriteRecord(tree, id, (record) => {
    record.notes.push({ at: NOTE_AT, promoted: false, text: "Noted on the branch" });
  });
  await repo.gitIn(tree, "commit", "--quiet", "--all", "--message", `note ${id} on the branch`);
}

async function squashOf(branch: string): Promise<string> {
  await repo.git("checkout", "--quiet", "main");
  await repo.git("merge", "--quiet", "--squash", branch);
  const squash = await repo.commitAll(`squash ${branch}`);
  await repo.git("push", "--quiet", "origin", "main");
  return squash;
}

async function mainFinishesATaskOfAnEarlierSquash(strays: Record<string, string> = {}): Promise<Merged> {
  await withOrigin(repo);
  await repo.git("checkout", "--quiet", "-b", "deps");
  repo.write("deps/versions.txt", "bumped\n");
  await repo.commitAll("bump the dependencies");
  await repo.git("push", "--quiet", "origin", "deps");

  await repo.git("checkout", "--quiet", "-b", "first", "main");
  const source = await startedTask(repo, sourceTask());
  repo.write(APP, "v2\n");
  await expectOk(repo, ["task", source, "--block", "Which version?"]);
  await repo.commitAll(`block ${source}`);
  await squashOf("first");

  await repo.git("branch", "--quiet", "second");
  repo.write(BUILD, "raised\n");
  await repo.commitAll("raise the size budget outside every task");
  await repo.git("push", "--quiet", "origin", "main");
  await repo.git("checkout", "--quiet", "second");
  const answered = await inPty(repo, ["approve", source, "--answer", "Version 2"], [{ keys: ["y"], shown: CHOICES }]);
  if (answered.exitCode !== 0) throw new Error(`answering ${source} failed: ${answered.transcript}`);
  repo.write(DONE_FILE, "done\n");
  await expectOk(repo, ["done"]);
  await repo.commitAll(`finish ${source}`);
  const docs = await startedTask(repo, docsTask());
  repo.write("docs/done.md", "done\n");
  await expectOk(repo, ["done"]);
  for (const [path, text] of Object.entries(strays)) repo.write(path, text);
  await repo.commitAll(`finish ${docs}`);
  const second = await squashOf("second");

  const tree = join(repo.parent, "deps-tree");
  await repo.git("worktree", "add", "--quiet", tree, "deps");
  await repo.gitIn(tree, "merge", "--quiet", "--no-edit", "origin/main");
  return { docs, second, source, tree };
}

describe("plain ari verify after a branch merged a pushed squash that finished a task of an earlier squash", () => {
  test(
    "leaves out both finished tasks, also when the squash changed a path outside every scope",
    async () => {
      const { tree } = await mainFinishesATaskOfAnEarlierSquash({ [OUTSIDE]: "stray\n" });

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(report.tasks).toEqual([]);
      expect(report.failed).toEqual([]);
      expect(exitCode).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "lends the scope of the earlier squash's task to the one that the branch changed after the merge",
    async () => {
      const { docs, second, source, tree } = await mainFinishesATaskOfAnEarlierSquash();
      await noteOnBranch(tree, docs);

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(outcomes(report)).toEqual({ [docs]: true });
      expect(report.tasks.map((task) => task.task)).not.toContain(source);
      expect(entryOf(report, docs).attested).toContainEqual({
        gate: "scope",
        reason: `${short(second)} starts 1 task and finishes 2; its paths are checked against the union of their scopes`,
        stage: "implement",
      });
      expect(exitCode).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "fails a path of the squash that no task it finishes holds once the branch changes the task",
    async () => {
      const { docs, tree } = await mainFinishesATaskOfAnEarlierSquash({ [OUTSIDE]: "stray\n" });
      await noteOnBranch(tree, docs);

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(entryOf(report, docs).gates.find((gate) => gate.gate === "scope")).toMatchObject({
        details: [`outside the scope: ${OUTSIDE}`],
        ok: false,
      });
      expect(report.failed).toEqual([docs]);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "judges the finished task again once the branch changes its record",
    async () => {
      const { source, tree } = await mainFinishesATaskOfAnEarlierSquash();
      rewriteRecord(tree, source, (record) => {
        record.stage += 1;
      });
      await repo.gitIn(tree, "commit", "--quiet", "--all", "--message", `change ${source} on the branch`);

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(report.failed).toContain(source);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "judges a task that the branch itself started in a pushed commit and finished in an unpushed one",
    async () => {
      const { tree } = await mainFinishesATaskOfAnEarlierSquash();
      await repo.git("worktree", "remove", "--force", tree);
      await repo.git("checkout", "--quiet", "deps");
      await repo.git("reset", "--quiet", "--hard", "origin/deps");
      const own = await startedTask(repo, docsTask({ title: "Write the branch's docs" }));
      await repo.commitAll(`start ${own}`);
      await repo.git("push", "--quiet", "origin", "deps");
      repo.write("docs/done.md", "done\n");
      await expectOk(repo, ["done"]);
      repo.write(OUTSIDE, "stray\n");
      await repo.commitAll(`finish ${own}`);
      await repo.git("merge", "--quiet", "--no-edit", "--strategy-option", "ours", "origin/main");

      const { exitCode, report } = await verifyIn(repo, []);

      expect(entryOf(report, own).gates.find((gate) => gate.gate === "scope")).toMatchObject({
        details: [`outside the scope: ${OUTSIDE}`],
        ok: false,
      });
      expect(report.failed).toContain(own);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  for (const argv of [["--base", "origin/deps"], ["--all"]]) {
    test(
      `judges that task under ${argv.join(" ")} as before`,
      async () => {
        const { docs, source, tree } = await mainFinishesATaskOfAnEarlierSquash();

        const { exitCode, report } = await verifyIn(repo, argv, tree);

        expect(outcomes(report)).toEqual({ [docs]: false, [source]: false });
        expect(exitCode).toBe(1);
      },
      FIXTURE_TIMEOUT_MS,
    );
  }

  test("documents which finished tasks a merge leaves out and whose scopes a pushed squash unites", () => {
    const design = readFileSync(join(PACKAGE_ROOT, "docs", "design.md"), "utf8");
    const reference = readFileSync(join(PACKAGE_ROOT, "docs", "reference.md"), "utf8");
    const agents = readFileSync(join(PACKAGE_ROOT, "AGENTS.md"), "utf8");

    for (const text of [design, reference]) {
      expect(text).toContain("a done task that the merged side holds unchanged");
      expect(text).toContain("wherever that task started");
    }
    expect(agents).toContain("a done or an unfinished task");
  });
});
