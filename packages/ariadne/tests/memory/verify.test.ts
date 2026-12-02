import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyProposal } from "../../src/services/sleep-apply";
import { readConfig, readTask, writeRecord } from "../../src/services/store";
import type { VerifyReport } from "../../src/services/verify";
import { addNote } from "../../src/services/workflow";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { activeTask, ari, ariJson, basicTask, finishActive } from "./helpers";

let repo: TestRepo;
let first: string;

beforeEach(async () => {
  repo = await createRepo();
  repo.write("src/app.txt", "v1\n");
  repo.write("docs/readme.md", "# Docs\n");
  await repo.commitAll("base");
  first = await activeTask(
    repo,
    basicTask("Add the source", { invariants: ["test -f src/app.txt"], lock: ["src/app.txt"] }),
  );
  repo.write("src/done.txt", "done\n");
  await finishActive(repo);
  await repo.commitAll("finish the source task");
});

afterEach(() => {
  repo.dispose();
});

function verdicts(report: VerifyReport): [string, boolean][] {
  return report.tasks.map((task) => [task.task, task.ok]);
}

describe("ari verify", () => {
  test("verifies every done task with --all and ignores later changes outside its own commits", async () => {
    repo.write("docs/readme.md", "# Docs, revised\n");
    await repo.commitAll("unrelated change outside the scope");

    const { data, exitCode } = ariJson<VerifyReport>(repo, "verify", "--all");

    expect(exitCode).toBe(0);
    expect(verdicts(data)).toEqual([[first, true]]);
    expect(data.tasks[0]?.gates.map((gate) => [gate.gate, gate.recorded, gate.current])).toEqual([
      ["checks", true, true],
      ["invariants", true, true],
      ["scope", true, true],
      ["locked", true, true],
    ]);
  });

  test("fails a task whose evidence no longer reproduces", async () => {
    await repo.git("rm", "--quiet", "src/done.txt");
    repo.write("src/app.txt", "v2\n");
    await repo.commitAll("break the task");

    const { data, exitCode } = ariJson<VerifyReport>(repo, "verify", "--all");

    expect(exitCode).toBe(1);
    expect(data.failed).toEqual([first]);
    const failing = data.tasks[0]?.gates.filter((gate) => !gate.ok).map((gate) => [gate.gate, gate.details]);
    expect(failing).toEqual([
      ["checks", ["works should pass but exited with 1"]],
      ["locked", ["changed src/app.txt"]],
    ]);
  });

  test("verifies only the tasks whose record changed since --base", async () => {
    const base = await repo.git("rev-parse", "HEAD");
    const second = await activeTask(
      repo,
      basicTask("Write docs", { checks: { works: { run: "true" } }, scope: ["docs/**"] }),
    );
    await finishActive(repo);
    await repo.commitAll("finish the docs task");

    const { data, exitCode } = ariJson<VerifyReport>(repo, "verify", "--base", base);

    expect(exitCode).toBe(0);
    expect(data).toMatchObject({ mode: "base", ref: base });
    expect(verdicts(data)).toEqual([[second, true]]);
  });

  test("keeps the scope of a done task at its finishing commit after a later note and promotion", async () => {
    repo.write("docs/readme.md", "# Docs, revised\n");
    const base = await repo.commitAll("unrelated change outside the scope");
    await addNote(repo.root, "The parser rejects tabs", { task: first });
    await repo.commitAll("note on the finished task");
    const proposal = join(repo.parent, "proposal.json");
    const entry = { kind: "gotcha", scope: [], text: "The parser rejects tabs." };
    writeFileSync(proposal, JSON.stringify({ promotions: [{ entry, notes: [0], task: first }] }));
    await applyProposal(repo.root, proposal);
    const uncommitted = ariJson<VerifyReport>(repo, "verify");
    await repo.commitAll("promote the note");

    const sinceBase = ariJson<VerifyReport>(repo, "verify", "--base", base);
    const everything = ariJson<VerifyReport>(repo, "verify", "--all");

    expect([uncommitted.exitCode, verdicts(uncommitted.data)]).toEqual([0, [[first, true]]]);
    expect([sinceBase.exitCode, verdicts(sinceBase.data)]).toEqual([0, [[first, true]]]);
    expect([everything.exitCode, verdicts(everything.data)]).toEqual([0, [[first, true]]]);
  });

  test("checks uncommitted done records by default and fails a done task without evidence", async () => {
    const config = readConfig(repo.root);
    const { record } = readTask(repo.root, first, config).task;
    writeRecord(repo.root, { ...record, evidence: [] });

    const run = ari(repo, "verify");

    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe(`FAILED ${first}\n  the task is done but has no stage evidence\n`);
    expect(ari(repo, "verify", "--all", "--base", "HEAD").exitCode).toBe(2);
  });
});
