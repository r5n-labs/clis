import { describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";
import {
  contractPath,
  DONE_FILE,
  docsTask,
  entryOf,
  finishedAround,
  finishedTask,
  LOCKED_FILE,
  rewriteRecord,
  SEED,
  sourceTask,
  TAMPERED,
  type Verified,
  verifyIn,
  withOrigin,
} from "../helpers/verify";

const SOURCE_LOCK = "src/**";
const APP = "src/app.txt";
const DOCS_DONE = { "docs/done.md": "done\n" };
const CRLF_FILE = "config/locked.txt";
const UPSTREAM_LOCK = '{"upstream":true}\n';
const LOCAL_AND_BASE = [[], ["--base", "main"]];
const NOTE_AT = "2026-12-01T00:00:00.000Z";

const repo = perTestRepo(() => seededRepo(SEED));

function lockedGate(report: Verified["report"], id: string) {
  return entryOf(report, id).gates.find((gate) => gate.gate === "locked");
}

function outcomes(report: Verified["report"]): Record<string, boolean> {
  return Object.fromEntries(report.tasks.map((task) => [task.task, task.ok]));
}

async function onFeature(): Promise<void> {
  await repo.git("checkout", "--quiet", "-b", "feature");
}

async function moveMain(files: Record<string, string>): Promise<void> {
  await repo.git("checkout", "--quiet", "main");
  for (const [path, text] of Object.entries(files)) repo.write(path, text);
  await repo.commitAll("upstream work");
  await repo.git("checkout", "--quiet", "feature");
}

async function acceptedChange(id: string, fields: ContractFields): Promise<void> {
  repo.write(contractPath(id), contractText(fields));
  await expectOk(repo, ["approve", id, "--contract", "--reason", "A person accepts the changed contract"]);
}

describe("ari verify of a done task's locks", () => {
  test("keeps a done lock when a later task of the branch changes a locked file", async () => {
    await withOrigin(repo);
    await onFeature();
    const locking = await finishedTask(repo, docsTask({ lock: [SOURCE_LOCK] }), DOCS_DONE);
    const later = await finishedTask(repo, sourceTask(), { [APP]: "v2\n", [DONE_FILE]: "done\n" });

    for (const argv of [...LOCAL_AND_BASE, ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, argv);

      expect(lockedGate(report, locking.id), argv.join(" ")).toMatchObject({ details: [], ok: true });
      expect(outcomes(report), argv.join(" ")).toEqual({ [locking.id]: true, [later.id]: true });
      expect(exitCode, argv.join(" ")).toBe(0);
    }
  });

  test("keeps a done lock of a task that started on a <ref> commit when the branch later merged newer <ref> work", async () => {
    await withOrigin(repo);
    const id = await startedTask(repo, docsTask({ lock: [SOURCE_LOCK] }));
    await repo.git("push", "--quiet", "origin", "main");
    await onFeature();
    repo.write("docs/done.md", "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll(`finish ${id}`);
    await repo.git("checkout", "--quiet", "main");
    repo.write("src/upstream.txt", "upstream\n");
    await repo.commitAll("upstream work under the lock");
    await repo.git("push", "--quiet", "origin", "main");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-edit", "origin/main");
    const later = await finishedTask(repo, sourceTask(), { [APP]: "v2\n", [DONE_FILE]: "done\n" });

    for (const argv of LOCAL_AND_BASE) {
      const { exitCode, report } = await verifyIn(repo, argv);

      expect(lockedGate(report, id), argv.join(" ")).toMatchObject({ details: [], ok: true });
      expect(outcomes(report), argv.join(" ")).toEqual({ [id]: true, [later.id]: true });
      expect(exitCode, argv.join(" ")).toBe(0);
    }
  });

  test("fails a done task whose own finishing commit changed a locked file", async () => {
    await withOrigin(repo);
    await onFeature();
    const locking = await finishedTask(repo, docsTask({ lock: [SOURCE_LOCK] }), DOCS_DONE, { [APP]: "tampered\n" });
    await finishedTask(repo, sourceTask());

    for (const argv of LOCAL_AND_BASE) {
      const { exitCode, report } = await verifyIn(repo, argv);

      expect(lockedGate(report, locking.id), argv.join(" ")).toMatchObject({ details: [`changed ${APP}`], ok: false });
      expect(exitCode, argv.join(" ")).toBe(1);
    }
  });

  test("compares an accepted lock with the finishing commit as it checks out, CRLF included", async () => {
    repo.write(".gitattributes", "config/*.txt text eol=crlf\n");
    repo.write(CRLF_FILE, "one\ntwo\n");
    await repo.commitAll("a file with CRLF line endings in the working tree");
    rmSync(join(repo.root, CRLF_FILE));
    await repo.git("checkout", "--", CRLF_FILE);
    await withOrigin(repo);
    await onFeature();
    const fields = docsTask({ lock: [CRLF_FILE] });
    const id = await startedTask(repo, fields);
    await repo.commitAll(`start ${id}`);
    await acceptedChange(id, {
      ...fields,
      criteria: [{ checks: ["works"], id: "AC-1", text: "The docs are written" }],
    });
    repo.write("docs/done.md", "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll(`finish ${id}`);
    const later = await finishedTask(
      repo,
      sourceTask({ checks: { works: { run: `test -f ${CRLF_FILE}` } }, scope: ["config/**"], title: "Edit the text" }),
      { [CRLF_FILE]: "one\nthree\n" },
    );

    const { exitCode, report } = await verifyIn(repo, []);

    expect(readFileSync(join(repo.root, CRLF_FILE), "utf8")).toBe("one\nthree\n");
    expect(lockedGate(report, id)).toMatchObject({ details: [], ok: true });
    expect(outcomes(report)).toEqual({ [id]: true, [later.id]: true });
    expect(exitCode).toBe(0);
  });

  test("does not count a locked file that the window merged from <ref> after <ref> changed it again", async () => {
    await onFeature();
    await moveMain({ [LOCKED_FILE]: UPSTREAM_LOCK });
    const { id } = await finishedAround(
      repo,
      sourceTask({ lock: [LOCKED_FILE], scope: ["src/**", "config/**"] }),
      async () => {
        await repo.git("merge", "--quiet", "--no-edit", "main");
      },
    );
    await moveMain({ [LOCKED_FILE]: TAMPERED });

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(lockedGate(report, id)).toMatchObject({ details: [], ok: true });
    expect(exitCode).toBe(0);
  });
});

describe("plain ari verify after a branch merged a base branch that squash-finished tasks and changed their records", () => {
  type Squash = { strays?: Record<string, string>; later?: boolean; accepted?: boolean };

  async function mergeSquashedMain({ accepted = false, later = true, strays = {} }: Squash): Promise<string[]> {
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "deps");
    repo.write("deps/versions.txt", "bumped\n");
    await repo.commitAll("bump the dependencies");
    await repo.git("push", "--quiet", "origin", "deps");
    await repo.git("checkout", "--quiet", "main");
    const fields = docsTask({ lock: [SOURCE_LOCK] });
    const locking = await startedTask(repo, fields);
    await repo.git("checkout", "--quiet", "-b", "work");
    const write = (files: Record<string, string>): void => {
      for (const [path, text] of Object.entries(files)) repo.write(path, text);
    };
    write(accepted ? { ...DOCS_DONE, ...strays } : DOCS_DONE);
    if (accepted) await acceptedChange(locking, { ...fields, scope: ["docs/**", SOURCE_LOCK] });
    await expectOk(repo, ["done"]);
    if (!accepted) write(strays);
    await repo.commitAll(`finish ${locking}`);
    const ids = [locking];
    if (later) ids.push((await finishedTask(repo, sourceTask(), { [APP]: "v2\n", [DONE_FILE]: "done\n" })).id);
    await repo.git("checkout", "--quiet", "main");
    repo.write("build.ts", "export {};\n");
    repo.write("src/other.txt", "other\n");
    await repo.commitAll("raise the size budgets");
    await repo.git("merge", "--quiet", "--squash", "work");
    await repo.git("commit", "--quiet", "--message", "squash the work");
    await repo.git("push", "--quiet", "origin", "main");
    await repo.git("checkout", "--quiet", "deps");
    await repo.git("merge", "--quiet", "--no-edit", "origin/main");
    for (const id of ids) {
      rewriteRecord(repo.root, id, (record) => {
        record.notes.push({ at: NOTE_AT, promoted: false, text: "Noted on the branch" });
      });
    }
    await repo.commitAll("note the merged tasks on the branch");
    return ids;
  }

  test("judges the squash-finished tasks over their own squash commit", async () => {
    const [locking = "", later = ""] = await mergeSquashedMain({});

    const { exitCode, report } = await verifyIn(repo, []);

    expect(entryOf(report, locking).problems).toEqual([]);
    expect(lockedGate(report, locking)).toMatchObject({ details: [], ok: true });
    expect(outcomes(report)).toEqual({ [later]: true, [locking]: true });
    expect(exitCode).toBe(0);
  });

  test("keeps a locked file that a person accepted before the squash", async () => {
    const [locking = ""] = await mergeSquashedMain({ accepted: true, later: false, strays: { [APP]: "accepted\n" } });

    const { exitCode, report } = await verifyIn(repo, []);

    expect(lockedGate(report, locking)).toMatchObject({ details: [], ok: true });
    expect(outcomes(report)).toEqual({ [locking]: true });
    expect(exitCode).toBe(0);
  });

  test("fails a squash-finished task whose own change touched a locked file", async () => {
    const [locking = ""] = await mergeSquashedMain({ later: false, strays: { [APP]: "tampered\n" } });

    const { exitCode, report } = await verifyIn(repo, []);

    expect(lockedGate(report, locking)).toMatchObject({ details: [`changed ${APP}`], ok: false });
    expect(exitCode).toBe(1);
  });
});
