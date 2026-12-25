import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  DONE_FILE,
  docsTask,
  entryOf,
  finishedTask,
  reopenedProblem,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  type Verified,
  verifyIn,
  withOrigin,
} from "../helpers/verify";

type Squashed = { done: string; blocked: string; squash: string; tree: string };
type Fixture = { strays?: Record<string, string> };

const PACKAGE_ROOT = join(import.meta.dir, "..", "..");
const APP = "src/app.txt";
const SOURCE_LOCK = "src/**";
const OUTSIDE = "notes/stray.txt";
const EXTRA = "src/extra.txt";
const DOCS_DONE = { "docs/done.md": "done\n" };
const FIXTURE_TIMEOUT_MS = 120_000;
const NOTE_AT = "2026-12-01T00:00:00.000Z";

const repo = perTestRepo(() => seededRepo(SEED));

function outcomes(report: Verified["report"]): Record<string, boolean> {
  return Object.fromEntries(report.tasks.map((task) => [task.task, task.ok]));
}

function gateOf(report: Verified["report"], id: string, kind: string) {
  return entryOf(report, id).gates.find((gate) => gate.gate === kind);
}

function writeIn(root: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

async function commitIn(root: string, message: string): Promise<void> {
  await repo.gitIn(root, "add", "--all");
  await repo.gitIn(root, "commit", "--quiet", "--message", message);
}

async function mergeSquashThatLeftATaskBlocked({ strays = {} }: Fixture = {}): Promise<Squashed> {
  await withOrigin(repo);
  await repo.git("checkout", "--quiet", "-b", "deps");
  repo.write("deps/versions.txt", "bumped\n");
  await repo.commitAll("bump the dependencies");
  await repo.git("push", "--quiet", "origin", "deps");
  await repo.git("checkout", "--quiet", "main");
  await repo.git("checkout", "--quiet", "-b", "work");
  const done = (await finishedTask(repo, docsTask({ lock: [SOURCE_LOCK] }), DOCS_DONE, strays)).id;
  const blocked = await startedTask(repo, sourceTask());
  repo.write(APP, "v2\n");
  await expectOk(repo, ["task", blocked, "--block", "Which version?"]);
  await repo.commitAll(`block ${blocked}`);
  await repo.git("checkout", "--quiet", "main");
  await repo.git("merge", "--quiet", "--squash", "work");
  const squash = await repo.commitAll("squash the work");
  await repo.git("push", "--quiet", "origin", "main");
  const tree = join(repo.parent, "deps-tree");
  await repo.git("worktree", "add", "--quiet", tree, "deps");
  await repo.gitIn(tree, "merge", "--quiet", "--no-edit", "origin/main");
  return { blocked, done, squash, tree };
}

async function noteOnBranch(tree: string, id: string): Promise<void> {
  rewriteRecord(tree, id, (record) => {
    record.notes.push({ at: NOTE_AT, promoted: false, text: "Noted on the branch" });
  });
  await commitIn(tree, `note ${id} on the branch`);
}

async function singleCommitBranch(): Promise<{ done: string; active: string; commit: string }> {
  await repo.git("checkout", "--quiet", "-b", "work");
  const done = (await finishedTask(repo, docsTask({ lock: [SOURCE_LOCK] }), DOCS_DONE)).id;
  const active = await startedTask(repo, sourceTask({ scope: [SOURCE_LOCK, "docs/**"] }));
  repo.write(APP, "v2\n");
  repo.write(EXTRA, "extra\n");
  await repo.commitAll(`change the source under ${active}`);
  await repo.git("checkout", "--quiet", "main");
  await repo.git("checkout", "--quiet", "-b", "pr");
  await repo.git("merge", "--quiet", "--squash", "work");
  return { active, commit: await repo.commitAll("squash the work"), done };
}

function expectOwnLocksCounted(report: Verified["report"], done: string): void {
  expect(gateOf(report, done, "scope")).toMatchObject({
    details: [`outside the scope: ${APP}`, `outside the scope: ${EXTRA}`],
    ok: false,
  });
  expect(gateOf(report, done, "locked")).toMatchObject({ details: [`changed ${APP}`, `added ${EXTRA}`], ok: false });
  expect(report.failed).toContain(done);
}

describe("a commit that starts and finishes a task and starts another that is unfinished", () => {
  for (const argv of [["--base", "main"], ["--all"]]) {
    test(
      `does not lend the unfinished task's scope to the finished one under ${argv.join(" ")}`,
      async () => {
        const { done } = await singleCommitBranch();

        const { exitCode, report } = await verifyIn(repo, argv);

        expectOwnLocksCounted(report, done);
        expect(exitCode).toBe(1);
      },
      FIXTURE_TIMEOUT_MS,
    );
  }

  test(
    "does not lend the unfinished task's scope to the finished one before the push",
    async () => {
      await withOrigin(repo);
      const { done } = await singleCommitBranch();

      const { exitCode, report } = await verifyIn(repo, []);

      expectOwnLocksCounted(report, done);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );
});

describe("plain ari verify after a branch merged a pushed squash that left a task unfinished", () => {
  test(
    "leaves out the finished and the unfinished task that the merge brought in unchanged",
    async () => {
      const { tree } = await mergeSquashThatLeftATaskBlocked({ strays: { [OUTSIDE]: "stray\n" } });

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(report.tasks).toEqual([]);
      expect(exitCode).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "judges the finished task by its squash once the branch changes its record",
    async () => {
      const { blocked, done, squash, tree } = await mergeSquashThatLeftATaskBlocked();
      await noteOnBranch(tree, done);

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(outcomes(report)).toEqual({ [done]: true });
      expect(report.tasks.map((task) => task.task)).not.toContain(blocked);
      expect(gateOf(report, done, "scope")).toMatchObject({ details: [], ok: true });
      expect(gateOf(report, done, "locked")).toMatchObject({ details: [], ok: true });
      expect(entryOf(report, done).attested).toContainEqual({
        gate: "scope",
        reason: `${short(squash)} starts 2 tasks and finishes 1; its paths are checked against the union of their scopes`,
        stage: "implement",
      });
      expect(entryOf(report, done).attested).toContainEqual({
        gate: "locked",
        reason: `${short(squash)} starts 2 tasks and finishes 1; locked paths that a companion's scope holds are not counted`,
        stage: "implement",
      });
      expect(exitCode).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "fails the own path of a finished task that the branch changed when no task of the squash holds it",
    async () => {
      const { done, tree } = await mergeSquashThatLeftATaskBlocked({ strays: { [OUTSIDE]: "stray\n" } });
      await noteOnBranch(tree, done);

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(gateOf(report, done, "scope")).toMatchObject({ details: [`outside the scope: ${OUTSIDE}`], ok: false });
      expect(report.failed).toEqual([done]);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "judges the unfinished task once the branch changes its record, and fails its own path outside its scope",
    async () => {
      const { blocked, tree } = await mergeSquashThatLeftATaskBlocked();
      rewriteRecord(tree, blocked, (record) => {
        record.notes.push({ at: NOTE_AT, promoted: false, text: "Noted on the branch" });
      });
      writeIn(tree, { [OUTSIDE]: "stray\n" });
      await commitIn(tree, `note ${blocked} on the branch`);

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(entryOf(report, blocked).problems).toContain(`outside the scope: ${OUTSIDE}`);
      expect(report.failed).toContain(blocked);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "judges the unfinished task that the worktree holds",
    async () => {
      const { blocked, tree } = await mergeSquashThatLeftATaskBlocked();
      await repo.git("worktree", "remove", tree);
      await repo.git("checkout", "--quiet", "deps");
      await repo.git("merge", "--quiet", "--no-edit", "origin/main");
      repo.write(OUTSIDE, "stray\n");

      const { exitCode, report } = await verifyIn(repo, []);

      expect(entryOf(report, blocked).problems).toContain(`outside the scope: ${OUTSIDE}`);
      expect(report.failed).toContain(blocked);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "leaves out an unfinished task older than the fork that the base branch moved on",
    async () => {
      await withOrigin(repo);
      const blocked = await startedTask(repo, sourceTask());
      repo.write(APP, "v2\n");
      await expectOk(repo, ["task", blocked, "--block", "Which version?"]);
      await repo.commitAll(`block ${blocked}`);
      await repo.git("push", "--quiet", "origin", "main");
      await repo.git("checkout", "--quiet", "-b", "deps");
      repo.write("deps/versions.txt", "bumped\n");
      await repo.commitAll("bump the dependencies");
      await repo.git("push", "--quiet", "origin", "deps");
      await repo.git("checkout", "--quiet", "main");
      rewriteRecord(repo.root, blocked, (record) => {
        record.notes.push({ at: NOTE_AT, promoted: false, text: "Noted on main" });
      });
      await repo.commitAll(`note ${blocked} on main`);
      await repo.git("push", "--quiet", "origin", "main");
      const tree = join(repo.parent, "deps-tree");
      await repo.git("worktree", "add", "--quiet", tree, "deps");
      await repo.gitIn(tree, "merge", "--quiet", "--no-edit", "origin/main");

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(report.tasks.map((task) => task.task)).not.toContain(blocked);
      expect(exitCode).toBe(0);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "judges the branch's own pushed unfinished task after it merged the base branch",
    async () => {
      await withOrigin(repo);
      await repo.git("checkout", "--quiet", "-b", "deps");
      const blocked = await startedTask(repo, sourceTask());
      repo.write(APP, "v2\n");
      await expectOk(repo, ["task", blocked, "--block", "Which version?"]);
      await repo.commitAll(`block ${blocked}`);
      await repo.git("push", "--quiet", "origin", "deps");
      await repo.git("checkout", "--quiet", "main");
      repo.write("build.ts", "export {};\n");
      await repo.commitAll("raise the size budgets");
      await repo.git("push", "--quiet", "origin", "main");
      const tree = join(repo.parent, "deps-tree");
      await repo.git("worktree", "add", "--quiet", tree, "deps");
      await repo.gitIn(tree, "merge", "--quiet", "--no-edit", "origin/main");
      writeIn(tree, { [OUTSIDE]: "stray\n" });
      await commitIn(tree, "a stray change");

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(entryOf(report, blocked).problems).toContain(`outside the scope: ${OUTSIDE}`);
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test(
    "reports a task that a pushed squash finished and the merge kept active",
    async () => {
      await withOrigin(repo);
      await repo.git("checkout", "--quiet", "-b", "deps");
      const reopened = await startedTask(repo, sourceTask());
      await repo.commitAll(`start ${reopened}`);
      await repo.git("push", "--quiet", "origin", "deps");
      await repo.git("checkout", "--quiet", "-b", "work");
      repo.write(DONE_FILE, "done\n");
      await expectOk(repo, ["done"]);
      await repo.commitAll(`finish ${reopened}`);
      await repo.git("checkout", "--quiet", "main");
      await repo.git("merge", "--quiet", "--squash", "work");
      const squash = await repo.commitAll("squash the work");
      await repo.git("push", "--quiet", "origin", "main");
      const tree = join(repo.parent, "deps-tree");
      await repo.git("worktree", "add", "--quiet", tree, "deps");
      await repo.gitIn(tree, "merge", "--quiet", "--no-edit", "--strategy", "ours", "origin/main");

      const { exitCode, report } = await verifyIn(repo, [], tree);

      expect(entryOf(report, reopened).problems).toContain(reopenedProblem(reopened, squash, "active"));
      expect(exitCode).toBe(1);
    },
    FIXTURE_TIMEOUT_MS,
  );

  test("documents the companions of a squash and the unfinished tasks that a merge brings in", () => {
    const design = readFileSync(join(PACKAGE_ROOT, "docs", "design.md"), "utf8");
    const reference = readFileSync(join(PACKAGE_ROOT, "docs", "reference.md"), "utf8");
    const agents = readFileSync(join(PACKAGE_ROOT, "AGENTS.md"), "utf8");

    for (const text of [design, reference]) {
      expect(text).toContain("done or not");
      expect(text).toContain("starts <n> tasks and finishes <m>");
      expect(text).toContain("brought in unchanged");
    }
    for (const text of [design, reference, agents]) expect(text).toContain("only for a pushed squash");
    expect(agents).toContain("broughtInUnchanged");
  });
});
