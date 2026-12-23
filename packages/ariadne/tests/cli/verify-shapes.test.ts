import { describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { addNote } from "../../src/services/workflow";
import { expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  cloneOf,
  commitAllIn,
  counterLines,
  countingCheck,
  DONE_FILE,
  docsTask,
  entryOf,
  findingsOf,
  finishedTask,
  LOCKED_FILE,
  SEED,
  sourceTask,
  verifyIn,
} from "../helpers/verify";

const OUTSIDE = "other/stray.txt";

const repo = perTestRepo(() => seededRepo(SEED));

async function headCommit(): Promise<string> {
  return repo.git("rev-parse", "HEAD");
}

async function moveMain(): Promise<void> {
  await repo.git("checkout", "--quiet", "main");
  repo.write("docs/readme.md", "# Docs, changed upstream\n");
  await repo.commitAll("upstream change");
}

function failures(report: Awaited<ReturnType<typeof verifyIn>>["report"]): Record<string, string[]> {
  return Object.fromEntries(report.tasks.map((task) => [task.task, findingsOf(task)]));
}

describe("ari verify in a clone that lacks the base of a task", () => {
  async function rebasedTask(strays: Record<string, string> = {}): Promise<{ id: string; clone: string }> {
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { id } = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }), undefined, strays);
    await moveMain();
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("rebase", "--quiet", "main");
    await repo.git("checkout", "--quiet", "main");
    await repo.git("merge", "--quiet", "--ff-only", "feature");
    return { clone: await cloneOf(repo, "single", "--single-branch", "--branch", "main"), id };
  }

  test("keeps a rebased task with a lock list, also after a later commit changes the locked file", async () => {
    const { clone, id } = await rebasedTask();

    const kept = await verifyIn(repo, ["--all"], clone);
    writeFileSync(join(clone, LOCKED_FILE), '{"changed":true}\n');
    await commitAllIn(repo, clone, "change the locked file");
    const later = await verifyIn(repo, ["--all"], clone);

    expect([kept.exitCode, failures(kept.report)]).toEqual([0, { [id]: [] }]);
    expect([later.exitCode, failures(later.report)]).toEqual([0, { [id]: [] }]);
  });

  test("fails a rebased task whose own commit changed the locked file", async () => {
    const { clone, id } = await rebasedTask({ [LOCKED_FILE]: '{"changed":true}\n' });

    const { exitCode, report } = await verifyIn(repo, ["--all"], clone);

    expect(exitCode).toBe(1);
    expect(failures(report)[id]).toContain(`changed ${LOCKED_FILE}`);
  });
});

describe("ari verify after a squash merge of several tasks", () => {
  async function squashTwoTasks(stray: boolean): Promise<string[]> {
    await repo.git("checkout", "--quiet", "-b", "feature");
    const source = await finishedTask(repo, sourceTask({ lock: [LOCKED_FILE] }));
    const docs = await finishedTask(repo, docsTask(), { "docs/done.md": "done\n" }, stray ? { [OUTSIDE]: "x\n" } : {});
    await moveMain();
    await repo.git("merge", "--quiet", "--squash", "feature");
    await repo.git("commit", "--quiet", "--message", "squash the feature");
    return [source.id, docs.id];
  }

  test("checks the squash commit against the scopes of every task it starts and finishes", async () => {
    const [source = "", docs = ""] = await squashTwoTasks(false);
    const clone = await cloneOf(repo, "single", "--single-branch", "--branch", "main");
    const expected = { [docs]: [], [source]: [] };

    expect(failures((await verifyIn(repo, ["--base", "main~1"])).report)).toEqual(expected);
    expect(failures((await verifyIn(repo, ["--all"])).report)).toEqual(expected);
    expect(failures((await verifyIn(repo, ["--all"], clone)).report)).toEqual(expected);
  });

  test("fails a path of the squash commit that no task's scope holds", async () => {
    const [source = "", docs = ""] = await squashTwoTasks(true);
    const problem = [`outside the scope: ${OUTSIDE}`];

    for (const mode of [["--base", "main~1"], ["--all"]]) {
      const { exitCode, report } = await verifyIn(repo, mode);
      expect(exitCode, mode.join(" ")).toBe(1);
      expect(failures(report), mode.join(" ")).toEqual({ [docs]: problem, [source]: problem });
    }
  });
});

describe("ari verify --base over the later history of a task", () => {
  test("keeps a task when a later commit of the range changes review.model and testGlobs", async () => {
    const config = JSON.parse(repo.read(".ari/config.json")) as Record<string, unknown>;
    const judge = { command: ["sh", "-c", "true", "judge", "{prompt}"], modelFlag: "--model", roles: ["review"] };
    const configure = (model: string, testGlobs: string[]): void =>
      repo.write(
        ".ari/config.json",
        `${JSON.stringify({ ...config, agents: { judge }, review: { agent: "judge", command: null, model }, testGlobs }, null, 2)}\n`,
      );
    configure("opus", ["**/*.test.*"]);
    const before = await repo.commitAll("a review agent");
    const { id } = await finishedTask(repo, sourceTask());
    configure("sonnet", ["**/*.spec.*"]);
    await repo.commitAll("change the review model and the test globs");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect([exitCode, failures(report)]).toEqual([0, { [id]: [] }]);
  });

  test("keeps a tdd task whose start, red stage and finish are separate commits", async () => {
    const before = await headCommit();
    const id = await startedTask(repo, sourceTask({ pack: "tdd" }));
    await repo.commitAll("start the task");
    repo.write("src/done.test.ts", "the test\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll("red");
    repo.write(DONE_FILE, "green\n");
    await expectOk(repo, ["done"]);
    await expectOk(repo, ["done"]);
    await repo.commitAll("green and refactor");

    const { exitCode, report } = await verifyIn(repo, ["--base", before]);

    expect([exitCode, failures(report)]).toEqual([0, { [id]: [] }]);
  });
});

test("ari verify keeps an unchanged locked file that git converts to CRLF on checkout", async () => {
  repo.write(".gitattributes", "config/*.txt text eol=crlf\n");
  repo.write("config/locked.txt", "one\ntwo\n");
  const before = await repo.commitAll("a file with CRLF line endings in the working tree");
  const { id } = await finishedTask(repo, sourceTask({ lock: ["config/locked.txt"] }));
  const clone = await cloneOf(repo, "converted");

  expect(readFileSync(join(clone, "config/locked.txt"), "utf8")).toBe("one\r\ntwo\r\n");
  for (const mode of [["--base", before], ["--all"]]) {
    const { exitCode, report } = await verifyIn(repo, mode, clone);
    expect([exitCode, failures(report)], mode.join(" ")).toEqual([0, { [id]: [] }]);
  }
});

describe("ari verify of a done task whose record changed only in its notes", () => {
  test("runs none of its commands under --base and in local mode", async () => {
    const counter = join(repo.parent, "counter");
    const { finish, id } = await finishedTask(repo, sourceTask({ checks: { works: { run: countingCheck(counter) } } }));
    await addNote(repo.root, "The parser rejects tabs", { task: id });
    const ran = counterLines(counter);

    const local = await verifyIn(repo, []);
    await repo.commitAll("note on the finished task");
    const sinceFinish = await verifyIn(repo, ["--base", finish]);

    for (const { exitCode, report } of [local, sinceFinish]) {
      expect(exitCode).toBe(0);
      expect(entryOf(report, id)).toMatchObject({ gates: [], ok: true, problems: [], stage: "implement" });
    }
    expect(counterLines(counter)).toBe(ran);
  });
});
