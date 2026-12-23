import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { GateKind, StageEvidence, TaskRecord } from "../../src/domain/types";
import type { VerifyReport } from "../../src/services/verify";
import { ari, ariJson, CLI_ENTRY, cliEnv, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { type ContractFields, contractText } from "../helpers/tasks";

const CHECK = "test -f src/done.txt";
const UNKNOWN_HASH = "0".repeat(64);

const repo = perTestRepo(() => seededRepo({ "src/app.txt": "v1\n", "docs/readme.md": "# Docs\n" }));

function fields(pack: string): ContractFields {
  return {
    checks: { works: { run: CHECK } },
    criteria: [{ checks: ["works"], id: "AC-1", text: "The change is done" }],
    pack,
    scope: ["src/**"],
    title: "Finish the source",
  };
}

async function verifyJson(...argv: string[]): Promise<{ exitCode: number; report: VerifyReport }> {
  const result = await ari(repo, ["verify", ...argv, "--json"]);
  return { exitCode: result.exitCode, report: JSON.parse(result.stdout) as VerifyReport };
}

function rewriteRecord(id: string, change: (record: TaskRecord) => void): void {
  const path = `.ari/tasks/${id}.json`;
  const record = JSON.parse(repo.read(path)) as TaskRecord;
  change(record);
  repo.write(path, `${JSON.stringify(record, null, 2)}\n`);
}

function finalEvidence(record: TaskRecord): StageEvidence {
  const evidence = record.evidence.at(-1);
  if (evidence === undefined) throw new Error(`Record ${record.id} has no evidence`);
  return evidence;
}

function keepGates(record: TaskRecord, kinds: readonly GateKind[]): void {
  const evidence = finalEvidence(record);
  evidence.gates = evidence.gates.filter((gate) => kinds.includes(gate.gate));
}

describe("ari verify against a tampered done task", () => {
  let id: string;

  beforeEach(async () => {
    id = await startedTask(repo, fields("basic"));
    repo.write("src/done.txt", "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");
  });

  test.each<[string, (id: string) => void, string]>([
    [
      "drops the scope gate from the evidence",
      (task) =>
        rewriteRecord(task, (record) => {
          keepGates(record, ["criteria", "checks", "invariants", "locked"]);
        }),
      'the evidence of stage "implement" records the gates [criteria, checks, invariants, locked], but the pack runs [criteria, checks, invariants, scope, locked]',
    ],
    [
      "removes the frozen gates hash and every gate that can fail",
      (task) =>
        rewriteRecord(task, (record) => {
          record.gatesHash = null;
          keepGates(record, ["criteria"]);
        }),
      "the record has no frozen gates hash",
    ],
    [
      "makes the frozen gates hash unknown to drop the scope gate",
      (task) =>
        rewriteRecord(task, (record) => {
          record.gatesHash = UNKNOWN_HASH;
          keepGates(record, ["criteria", "checks", "invariants", "locked"]);
        }),
      'the record holds no scope evidence, but pack "basic" runs that gate',
    ],
    [
      "makes the frozen gates hash unknown to swap the check command",
      (task) =>
        rewriteRecord(task, (record) => {
          record.gatesHash = UNKNOWN_HASH;
          for (const gate of finalEvidence(record).gates) for (const check of gate.checks) check.command = "true";
        }),
      `the record holds no evidence that works (${JSON.stringify(CHECK)}) passed`,
    ],
    [
      "records a failing check as evidence for a check that still fails",
      (task) => {
        rmSync(join(repo.root, "src/done.txt"));
        rewriteRecord(task, (record) => {
          for (const gate of finalEvidence(record).gates.filter((candidate) => candidate.gate === "checks")) {
            gate.ok = false;
            for (const check of gate.checks) check.ok = false;
          }
        });
      },
      'the evidence of stage "implement" records a failing checks gate',
    ],
    [
      "swaps the recorded check command",
      (task) =>
        rewriteRecord(task, (record) => {
          for (const gate of finalEvidence(record).gates) for (const check of gate.checks) check.command = "true";
        }),
      `the checks evidence of stage "implement" ran works ("true", expect pass), but the contract asks for works (${JSON.stringify(CHECK)}, expect pass)`,
    ],
    [
      "claims evidence for a stage the pack does not have",
      (task) =>
        rewriteRecord(task, (record) => {
          finalEvidence(record).stage = "explore";
        }),
      'evidence 1 is for stage "explore", but stage 1 of pack "basic" is "implement"',
    ],
    [
      "widens the scope of the contract after the task is done",
      (task) => repo.write(`.ari/tasks/${task}.md`, contractText({ ...fields("basic"), scope: ["**"] })),
      "the contract changed after the start or the last accepted change froze it; a done contract changes only when a person accepts a change of its checks, invariants or criteria with 'ari approve <id> --contract --reason <text>'",
    ],
  ])("fails a record that %s", async (_name, tamper, problem) => {
    tamper(id);
    repo.write("docs/readme.md", "# Docs, changed outside the scope\n");
    await repo.commitAll("tamper with the task");

    const { exitCode, report } = await verifyJson("--all");

    expect(exitCode).toBe(1);
    expect(report.failed).toEqual([id]);
    expect(report.tasks[0]?.problems).toContain(problem);
  });
});

test("ari verify runs the contract's commands, never a command that only the record names", async () => {
  const id = await startedTask(repo, fields("basic"));
  repo.write("src/done.txt", "done\n");
  await expectOk(repo, ["done"]);
  await repo.commitAll("finish the task");
  const marker = join(repo.parent, "ran-from-the-record");
  rewriteRecord(id, (record) => {
    for (const gate of finalEvidence(record).gates) {
      for (const check of gate.checks) check.command = `touch '${marker}'; ${CHECK}`;
    }
  });
  await repo.commitAll("tamper with the record");

  for (const mode of [["--all"], ["--base", "main~1"]]) {
    const { exitCode, report } = await verifyJson(...mode);
    expect(exitCode, mode.join(" ")).toBe(1);
    expect(report.tasks[0]?.problems.join("\n")).toContain("but the contract asks for works");
  }
  expect(existsSync(marker)).toBe(false);
});

const DAMAGES: Record<string, { apply: (id: string) => void; problem: string }> = {
  "a corrupt record": { apply: (id) => repo.write(`.ari/tasks/${id}.json`, "{"), problem: "is not valid JSON" },
  "a deleted contract": {
    apply: (id) => rmSync(join(repo.root, `.ari/tasks/${id}.md`)),
    problem: "has a record but no contract",
  },
  "a rewritten contract": {
    apply: (id) => repo.write(`.ari/tasks/${id}.md`, contractText({ ...fields("basic"), scope: ["**"] })),
    problem: "a done contract changes only when a person accepts a change",
  },
  "an unreadable contract": {
    apply: (id) => repo.write(`.ari/tasks/${id}.md`, "no front matter"),
    problem: "Invalid contract",
  },
};

test.each(Object.entries(DAMAGES))("ari verify fails a done task with %s in every mode", async (_name, damage) => {
  const id = await startedTask(repo, fields("basic"));
  repo.write("src/done.txt", "done\n");
  await expectOk(repo, ["done"]);
  await repo.commitAll("finish the task");
  const expectFailure = async (...argv: string[]): Promise<void> => {
    const { exitCode, report } = await verifyJson(...argv);
    expect(exitCode).toBe(1);
    expect(report.failed).toEqual([id]);
    expect(report.tasks[0]?.problems.join()).toContain(damage.problem);
  };

  damage.apply(id);
  await expectFailure();

  await repo.commitAll("damage the task");
  await expectFailure("--base", "main~2");
  await expectFailure("--base", "main~1");
  await expectFailure("--all");
});

describe("ari verify after the history of a task was rewritten", () => {
  const OUTSIDE = "docs/outside.md";

  async function finishTask(task: ContractFields, file: string, outside = false): Promise<string> {
    const id = await startedTask(repo, task);
    repo.write(file, "done\n");
    await expectOk(repo, ["done"]);
    if (outside) repo.write(OUTSIDE, "outside the scope\n");
    await repo.commitAll(`finish ${id}`);
    return id;
  }

  async function moveMain(): Promise<void> {
    await repo.git("checkout", "--quiet", "main");
    repo.write("docs/readme.md", "# Docs, changed upstream\n");
    await repo.commitAll("upstream change");
  }

  async function squash(): Promise<string> {
    await moveMain();
    await repo.git("merge", "--quiet", "--squash", "feature");
    await repo.git("commit", "--quiet", "--message", "squash the feature");
    return "main~1";
  }

  async function rebase(): Promise<string> {
    await moveMain();
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("rebase", "--quiet", "main");
    return "main";
  }

  async function outsideScope(...argv: string[]): Promise<Record<string, string[]>> {
    const { report } = await verifyJson(...argv);
    return Object.fromEntries(
      report.tasks.map((task) => [task.task, [...task.problems, ...task.gates.flatMap((gate) => gate.details)]]),
    );
  }

  test.each<[string, boolean, () => Promise<string>]>([
    ["keeps a task that stayed in its scope after a squash merge", false, squash],
    ["keeps a task that stayed in its scope after a rebase", false, rebase],
    ["fails a task that left its scope after a squash merge", true, squash],
    ["fails a task that left its scope after a rebase", true, rebase],
  ])("%s", async (_name, outside, rewrite) => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    const id = await finishTask(fields("basic"), "src/done.txt", outside);
    const ref = await rewrite();
    const expected = { [id]: outside ? [`outside the scope: ${OUTSIDE}`] : [] };

    expect(await outsideScope("--base", ref)).toEqual(expected);
    expect(await outsideScope("--all")).toEqual(expected);
  });

  test("keeps a task that started on main and was rebased over upstream work", async () => {
    const id = await startedTask(repo, fields("basic"));
    await repo.git("checkout", "--quiet", "-b", "feature");
    repo.write("src/done.txt", "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");
    await rebase();

    expect(await outsideScope("--base", "main")).toEqual({ [id]: [] });
    expect(await outsideScope("--all")).toEqual({ [id]: [] });
  });

  test("keeps the tasks of one rebased branch apart", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    const first = await finishTask(fields("basic"), "src/done.txt");
    const second = await finishTask({ ...fields("basic"), scope: ["docs/**"], title: "Write docs" }, "docs/done.md");
    await rebase();

    expect(await outsideScope("--base", "main")).toEqual({ [first]: [], [second]: [] });
    expect(await outsideScope("--all")).toEqual({ [first]: [], [second]: [] });
  });

  test("keeps a task rebased over another task's finish on an integration branch", async () => {
    const docs = {
      ...fields("basic"),
      checks: { works: { run: "test -f docs/done.md" } },
      scope: ["docs/**"],
      title: "Write docs",
    };
    const ids: string[] = [];
    for (const task of [fields("basic"), docs]) {
      const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", task.title]);
      repo.write(created.contractPath, contractText(task));
      await expectOk(repo, ["task", created.id, "--ready"]);
      ids.push(created.id);
    }
    const [source = "", written = ""] = ids;
    await repo.commitAll("ready both tasks");
    const launch = await repo.git("rev-parse", "HEAD");
    await repo.git("checkout", "--quiet", "-b", "source-task");
    await expectOk(repo, ["task", source, "--start"]);
    repo.write("src/done.txt", "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll(`finish ${source}`);
    await repo.git("checkout", "--quiet", "-b", "queue", launch);
    await expectOk(repo, ["task", written, "--start"]);
    repo.write("docs/done.md", "done\n");
    await expectOk(repo, ["done"]);
    await repo.commitAll(`finish ${written}`);
    await repo.git("checkout", "--quiet", "source-task");
    await repo.git("rebase", "--quiet", "queue");
    await repo.git("checkout", "--quiet", "queue");
    await repo.git("merge", "--quiet", "--ff-only", "source-task");

    expect(await outsideScope("--base", launch)).toEqual({ [source]: [], [written]: [] });
  });

  test("keeps a merged task that moved its base to upstream work", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    const id = await startedTask(repo, fields("basic"));
    repo.write("src/done.txt", "done\n");
    await repo.commitAll("work");
    await moveMain();
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-edit", "main");
    await expectOk(repo, ["approve", id, "--contract", "--reason", "Integrated main", "--onto", "main"]);
    await expectOk(repo, ["done"]);
    await repo.commitAll("finish the task");
    await repo.git("checkout", "--quiet", "main");
    await repo.git("merge", "--quiet", "--ff-only", "feature");

    expect(await outsideScope("--all")).toEqual({ [id]: [] });
  });

  test("asks for the full history when a shallow clone misses the base commit", async () => {
    const id = await startedTask(repo, fields("basic"));
    const start = await repo.git("rev-parse", "HEAD");
    repo.write("src/done.txt", "done\n");
    await expectOk(repo, ["done"]);
    repo.write(OUTSIDE, "outside the scope\n");
    await repo.git("add", OUTSIDE);
    await repo.git("commit", "--quiet", "--message", "work");
    await repo.commitAll("finish the task");
    const clone = join(repo.parent, "clone");
    await repo.git("clone", "--quiet", "--depth", "2", `file://${repo.root}`, clone);

    const { exitCode, stdout } = await ari(repo, ["verify", "--all", "--json"], { cwd: clone });

    expect(exitCode).toBe(1);
    const { tasks } = JSON.parse(stdout) as VerifyReport;
    expect(tasks.map((task) => [task.task, task.gates.flatMap((gate) => gate.details)])).toEqual([
      [id, [`the base commit ${start} is not in this clone; fetch the full history`]],
    ]);
  });
});

test("ari verify --all ignores an unfinished task whose contract cannot be read", async () => {
  const id = await startedTask(repo, fields("basic"));
  repo.write(`.ari/tasks/${id}.md`, "no front matter");

  expect(await verifyJson("--all")).toMatchObject({ exitCode: 0, report: { failed: [], tasks: [] } });
});

test("ari verify --all keeps a task that finished before its pack gained a gate; --base does not accept it", async () => {
  const pack = (gates: string[]): void =>
    repo.write(
      ".ari/packs/team.yaml",
      `name: team\nstages:\n  - name: build\n    instruction: Build it.\n    gates:\n${gates.map((gate) => `      - ${gate}\n`).join("")}`,
    );
  pack(["{ kind: checks, select: all, expect: pass }", "{ kind: scope }"]);
  await repo.commitAll("team pack");
  const id = await startedTask(repo, fields("team"));
  repo.write("src/done.txt", "done\n");
  await expectOk(repo, ["done"]);
  await repo.commitAll("finish the task");
  pack(["{ kind: checks, select: all, expect: pass }", "{ kind: scope }", "{ kind: locked }"]);
  await repo.commitAll("extend the pack");

  expect(await verifyJson("--all")).toMatchObject({ exitCode: 0, report: { failed: [] } });
  expect(await verifyJson("--base", "HEAD~2")).toMatchObject({ exitCode: 1, report: { failed: [id] } });
});

test("ari verify run by a git hook keeps a check's own repository apart from the project", async () => {
  const linked = join(repo.parent, "linked");
  const scratch = join(repo.parent, "scratch");
  const check = `rm -rf '${scratch}' && git init --quiet '${scratch}' && git -C '${scratch}' config ari.scratch yes && test -d '${scratch}/.git'`;
  await startedTask(repo, { ...fields("basic"), checks: { works: { run: check } } });
  await expectOk(repo, ["done"]);
  await repo.commitAll("finish the task");
  await repo.git("worktree", "add", "--quiet", "-b", "linked", linked);

  const verified = Bun.spawnSync([process.execPath, CLI_ENTRY, "verify", "--all", "--json"], {
    cwd: linked,
    env: { ...cliEnv(repo), GIT_DIR: join(repo.root, ".git", "worktrees", "linked"), GIT_PREFIX: "" },
    stdin: "ignore",
  });

  expect(await repo.git("config", "--default", "unset", "--get", "ari.scratch")).toBe("unset");
  expect(JSON.parse(verified.stdout.toString())).toMatchObject({ failed: [], tasks: [{ ok: true, status: "done" }] });
  expect(verified.exitCode).toBe(0);
});

test("ari verify accepts an unfinished tdd task whose red stage checks now pass", async () => {
  const id = await startedTask(repo, fields("tdd"));
  await expectOk(repo, ["done"]);
  repo.write("src/done.txt", "green\n");

  const { exitCode, report } = await verifyJson();

  expect(exitCode).toBe(0);
  expect(report.tasks.map((task) => [task.task, task.stage, task.ok, task.problems])).toEqual([[id, "red", true, []]]);
  expect(report.tasks[0]?.gates.map((gate) => gate.gate)).toEqual(["scope"]);
});
