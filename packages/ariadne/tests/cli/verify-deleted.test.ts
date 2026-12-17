import { describe, expect, test } from "bun:test";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  contractPath,
  counterLines,
  countingCheck,
  DONE_FILE,
  deletedProblem,
  entryOf,
  finishedTask,
  forgeFinishedTask,
  LOCKED_FILE,
  recordPath,
  reopenedProblem,
  rewriteRecord,
  SCRIPT,
  SEED,
  scriptTask,
  sourceTask,
  TAMPERED,
  verifyIn,
} from "../helpers/verify";

const PACKAGE = join(import.meta.dir, "..", "..");
const RENAMED = "renamed-task";
const NEW_INCARNATION = "2026-11-30T00:00:00.000Z";

const repo = perTestRepo(() => seededRepo(SEED));

async function headCommit(): Promise<string> {
  return repo.git("rev-parse", "HEAD");
}

function removeTask(id: string): void {
  for (const path of [recordPath(id), contractPath(id)]) rmSync(join(repo.root, path), { force: true });
}

function reopen(id: string): void {
  rewriteRecord(repo.root, id, (record) => {
    record.status = "active";
  });
}

describe("ari verify reports a deleted done task", () => {
  test("whose contract and record were deleted after the finish and whose locked file changed", async () => {
    const before = await headCommit();
    const { finish, id } = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    removeTask(id);
    repo.write(LOCKED_FILE, '{"tampered":true}\n');
    const erase = await repo.commitAll("erase the task");

    for (const mode of [["--base", finish], ["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);

      expect(exitCode, mode.join(" ")).toBe(1);
      expect(report.failed, mode.join(" ")).toEqual([id]);
      expect(entryOf(report, id), mode.join(" ")).toMatchObject({
        gates: [],
        ok: false,
        problems: [deletedProblem(id, erase)],
        stage: null,
        status: "invalid",
      });
    }
  });

  test("whose record was deleted and then created again for a new task", async () => {
    const before = await headCommit();
    const { id } = await finishedTask(repo, sourceTask());
    removeTask(id);
    const erase = await repo.commitAll("erase the task");
    const again = await startedTask(repo, sourceTask());
    await repo.commitAll("start a new task under the same id");

    expect(again).toBe(id);
    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toContain(deletedProblem(id, erase));
    }
  });

  test("but not one whose record came back as it was", async () => {
    const before = await headCommit();
    const { finish, id } = await finishedTask(repo, sourceTask());
    removeTask(id);
    await repo.commitAll("erase the task");
    await repo.git("checkout", finish, "--", recordPath(id), contractPath(id));
    await repo.commitAll("restore the task");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect([exitCode, report.failed], mode.join(" ")).toEqual([0, []]);
    }
  });

  test("when the whole .ari directory was deleted", async () => {
    const before = await headCommit();
    const { id } = await finishedTask(repo, sourceTask());
    await repo.git("rm", "-r", "--quiet", ".ari");
    const erase = await repo.commitAll("remove ari");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toEqual([deletedProblem(id, erase)]);
    }
    expect(await verifyIn(repo, [])).toMatchObject({ exitCode: 0, report: { failed: [], tasks: [] } });
  });

  test("whose record only a merge deleted", async () => {
    const before = await headCommit();
    await repo.git("branch", "side");
    const { id } = await finishedTask(repo, sourceTask());
    await repo.git("checkout", "--quiet", "side");
    repo.write("other/side.txt", "side\n");
    await repo.commitAll("side work");
    await repo.git("checkout", "--quiet", "main");
    await repo.git("merge", "--quiet", "--no-commit", "--no-ff", "side");
    await repo.git("rm", "--quiet", recordPath(id), contractPath(id));
    await repo.git("commit", "--quiet", "--no-edit");
    const merge = await headCommit();

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toEqual([deletedProblem(id, merge)]);
    }
  });

  test("whose record was renamed to another id", async () => {
    const before = await headCommit();
    const { id } = await finishedTask(repo, sourceTask());
    await repo.git("mv", recordPath(id), recordPath(RENAMED));
    await repo.git("mv", contractPath(id), contractPath(RENAMED));
    const rename = await repo.commitAll("rename the task");

    for (const mode of [["--base", before], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toEqual([deletedProblem(id, rename)]);
    }
  });

  test("whose record a check of another task writes back while verify runs", async () => {
    const before = await headCommit();
    const { finish, id } = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    const restore = [recordPath(id), contractPath(id)].map((path) => `git show ${finish}:${path} > ${path}`);
    const helper = await finishedTask(repo, scriptTask("Zap the leftovers"), {
      [SCRIPT]: `${restore.join("; ")}; true\n`,
    });
    removeTask(id);
    rmSync(join(repo.root, DONE_FILE));
    repo.write(LOCKED_FILE, TAMPERED);
    const erase = await repo.commitAll("erase the finished task and change its locked file");

    expect([id, helper.id].sort()).toEqual([id, helper.id]);
    for (const mode of [["--base", finish], ["--base", before], ["--all"]]) {
      removeTask(id);
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toEqual([deletedProblem(id, erase)]);
    }
  });
});

describe("ari verify reports a done task that is no longer done", () => {
  test("after a commit reopened its record", async () => {
    const before = await headCommit();
    const { finish, id } = await finishedTask(repo, sourceTask());
    reopen(id);
    await repo.commitAll("reopen the task");

    for (const mode of [
      ["--base", before],
      ["--base", finish],
    ]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toContain(reopenedProblem(id, finish, "active"));
    }
  });

  test("when the working tree reopened or deleted its record", async () => {
    const { finish, id } = await finishedTask(repo, sourceTask());

    reopen(id);
    const reopened = await verifyIn(repo, []);
    await repo.git("checkout", "--", recordPath(id));
    removeTask(id);
    const deleted = await verifyIn(repo, []);

    expect(reopened.exitCode).toBe(1);
    expect(entryOf(reopened.report, id).problems).toContain(reopenedProblem(id, finish, "active"));
    expect(deleted.exitCode).toBe(1);
    expect(entryOf(deleted.report, id).problems).toEqual([reopenedProblem(id, finish, "deleted")]);
  });

  test("and runs no command of a record that claims to be a new task under its id", async () => {
    const before = await headCommit();
    const counter = join(repo.parent, "counter");
    const { finish, id } = await finishedTask(repo, sourceTask());
    forgeFinishedTask(repo.root, id, sourceTask(), countingCheck(counter, "true"));
    rewriteRecord(repo.root, id, (record) => {
      const [created] = record.history;
      if (created !== undefined) created.at = NEW_INCARNATION;
    });
    rmSync(join(repo.root, DONE_FILE));
    await repo.commitAll("claim a new task under the same id");

    for (const mode of [["--base", before], ["--base", finish], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(entryOf(report, id).problems, mode.join(" ")).toContain(reopenedProblem(id, finish, "replaced"));
    }
    expect(counterLines(counter)).toBe(0);
  });

  test("after a merge kept the side on which it was still active", async () => {
    const before = await headCommit();
    const id = await startedTask(repo, sourceTask());
    await repo.commitAll("start the task");
    await repo.git("checkout", "--quiet", "-b", "side");
    repo.write(DONE_FILE, "done\n");
    await expectOk(repo, ["done"]);
    const finish = await repo.commitAll("finish the task on a side branch");
    await repo.git("checkout", "--quiet", "main");
    rewriteRecord(repo.root, id, (record) => {
      record.notes.push({ at: "2026-12-01T00:00:00.000Z", promoted: false, text: "Noted on main" });
    });
    await repo.commitAll("note on main");
    await repo.git("merge", "--quiet", "--strategy", "ours", "--no-edit", "side");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toEqual([reopenedProblem(id, finish, "active")]);
  });
});

describe("the warning before .ari is deleted", () => {
  test("the uninstall hint and the reference say that ari verify --all reports the deleted done tasks", async () => {
    const result = await ari(repo, ["uninstall", "--dry-run", "--json"]);
    const { kept } = JSON.parse(result.stdout) as { kept: { what: string; how: string }[] };
    const reference = readFileSync(join(PACKAGE, "docs", "reference.md"), "utf8");

    expect(kept.find((item) => item.what.startsWith(".ari/"))?.how).toContain(
      "deleting .ari/tasks makes 'ari verify --all' report every done task that it held",
    );
    expect(reference).toContain("deleting `.ari/tasks` makes `ari verify --all` report every done task that it held");
  });
});
