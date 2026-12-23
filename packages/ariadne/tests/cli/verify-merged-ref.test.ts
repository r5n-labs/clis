import { describe, expect, test } from "bun:test";
import { expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  DONE_FILE,
  docsTask,
  entryOf,
  finishedAround,
  finishedTask,
  LOCKED_FILE,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  TAMPERED,
  verifyIn,
} from "../helpers/verify";
import { attested } from "../helpers/verify-forge";

const SHARED = "src/shared.test.ts";
const MADE_UP_BASE = "1234567890abcdef1234567890abcdef12345678";
const UPSTREAM_LOCK = '{"upstream":true}\n';
const BRANCH_TEST = "tests/new-behaviour.test.txt";

const repo = perTestRepo(() => seededRepo(SEED));

async function onFeature(): Promise<void> {
  await repo.git("checkout", "--quiet", "-b", "feature");
}

async function earlierTask(): Promise<void> {
  await finishedTask(repo, sourceTask(), { [DONE_FILE]: "done\n", [SHARED]: "export {};\n" });
}

async function moveMain(files: Record<string, string> = { "docs/upstream.md": "upstream work\n" }): Promise<void> {
  await repo.git("checkout", "--quiet", "main");
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  await repo.commitAll("upstream work");
  await repo.git("checkout", "--quiet", "feature");
}

async function mergeMain(): Promise<void> {
  await repo.git("merge", "--quiet", "--no-edit", "main");
}

async function mergeMainResolving(resolve: () => Promise<void>): Promise<void> {
  await repo.git("merge", "--quiet", "--no-ff", "--no-commit", "main");
  await resolve();
  await repo.git("commit", "--quiet", "--no-edit");
}

function lockingTask() {
  return sourceTask({ lock: [LOCKED_FILE], scope: ["src/**", "config/**"] });
}

async function commitLocked(text: string, message: string): Promise<void> {
  repo.write(LOCKED_FILE, text);
  await repo.git("add", LOCKED_FILE);
  await repo.git("commit", "--quiet", "--message", message);
}

function lockedGate(report: Awaited<ReturnType<typeof verifyIn>>["report"], id: string) {
  return entryOf(report, id).gates.find((gate) => gate.gate === "locked");
}

describe("ari verify --base on a branch that merged <ref>", () => {
  test("keeps the locks of a later task on a file that an earlier task of the branch added", async () => {
    await onFeature();
    await earlierTask();
    const later = await finishedTask(repo, docsTask({ lock: [SHARED] }), { "docs/done.md": "done\n" });
    await moveMain();
    await mergeMain();

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.failed).toEqual([]);
    expect(lockedGate(report, later.id)).toMatchObject({ ok: true });
    expect(exitCode).toBe(0);
  });

  test("compares the locked files with the parent of the start commit when that is a commit of the range", async () => {
    await onFeature();
    await earlierTask();
    const id = await startedTask(repo, docsTask({ lock: [SHARED] }));
    repo.write("docs/done.md", "done\n");
    await expectOk(repo, ["done"]);
    rewriteRecord(repo.root, id, (record) => {
      record.base = MADE_UP_BASE;
    });
    await repo.commitAll(`finish ${id}`);
    const parent = await repo.git("rev-parse", "HEAD~1");
    await moveMain();
    await mergeMain();

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);
    const missing = `the base commit ${short(MADE_UP_BASE)} is not in this clone`;

    expect(report.failed).toEqual([]);
    expect(entryOf(report, id).attested).toContainEqual(
      attested(
        "locked",
        "implement",
        `${missing}; the locked files are compared with ${short(parent)}, the parent of the start commit`,
      ),
    );
    expect(exitCode).toBe(0);
  });

  test("does not count a change to a locked file that the branch took from <ref> by a merge", async () => {
    await onFeature();
    await moveMain({ [LOCKED_FILE]: UPSTREAM_LOCK });
    const { id } = await finishedAround(repo, lockingTask(), mergeMain);

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [], ok: true });
    expect(exitCode).toBe(0);
  });

  test("counts a locked file that a commit of the branch changed, also when <ref> holds the same content", async () => {
    await onFeature();
    await moveMain({ [LOCKED_FILE]: UPSTREAM_LOCK });
    const { id } = await finishedAround(repo, lockingTask(), async () => {
      await commitLocked(UPSTREAM_LOCK, "change the locked file on the branch");
      await mergeMain();
    });

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [`changed ${LOCKED_FILE}`], ok: false });
    expect(exitCode).toBe(1);
  });

  test("does not count a locked file that <ref> deleted and the branch's merge took", async () => {
    await onFeature();
    await repo.git("checkout", "--quiet", "main");
    await repo.git("rm", "--quiet", LOCKED_FILE);
    await repo.commitAll("drop the configuration upstream");
    await repo.git("checkout", "--quiet", "feature");
    const { id } = await finishedAround(repo, lockingTask(), mergeMain);

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [], ok: true });
    expect(exitCode).toBe(0);
  });

  test("counts a locked file of the branch that a merge of <ref> deletes in its resolution", async () => {
    await onFeature();
    repo.write(BRANCH_TEST, "a failing test that the task must make pass\n");
    await repo.commitAll("a person writes the test");
    await moveMain();
    const { id } = await finishedAround(repo, sourceTask({ lock: [BRANCH_TEST] }), () =>
      mergeMainResolving(async () => {
        await repo.git("rm", "--quiet", BRANCH_TEST);
      }),
    );

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [`deleted ${BRANCH_TEST}`], ok: false });
    expect(exitCode).toBe(1);
  });

  test("counts a locked file that a merge of <ref> turns back into the text <ref> still holds", async () => {
    await onFeature();
    repo.write(LOCKED_FILE, UPSTREAM_LOCK);
    await repo.commitAll("strengthen the locked file on the branch");
    await moveMain();
    const { id } = await finishedAround(repo, lockingTask(), () =>
      mergeMainResolving(async () => {
        repo.write(LOCKED_FILE, SEED[LOCKED_FILE]);
        await repo.git("add", LOCKED_FILE);
      }),
    );

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [`changed ${LOCKED_FILE}`], ok: false });
    expect(exitCode).toBe(1);
  });

  test("counts a locked file that <ref> changed when the merge resolves it differently from the automatic merge", async () => {
    await onFeature();
    await moveMain({ [LOCKED_FILE]: UPSTREAM_LOCK });
    const { id } = await finishedAround(repo, lockingTask(), () =>
      mergeMainResolving(async () => {
        repo.write(LOCKED_FILE, TAMPERED);
        await repo.git("add", LOCKED_FILE);
      }),
    );
    await moveMain({ [LOCKED_FILE]: TAMPERED });

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [`changed ${LOCKED_FILE}`], ok: false });
    expect(exitCode).toBe(1);
  });

  test("counts a locked file that the branch changed after merging <ref>", async () => {
    await onFeature();
    await moveMain({ [LOCKED_FILE]: UPSTREAM_LOCK });
    const { id } = await finishedAround(repo, lockingTask(), async () => {
      await mergeMain();
      await commitLocked(TAMPERED, "weaken the locked file");
    });

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [`changed ${LOCKED_FILE}`], ok: false });
    expect(exitCode).toBe(1);
  });
});
