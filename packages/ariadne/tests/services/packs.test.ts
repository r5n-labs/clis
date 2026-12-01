import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { GateKind, GateResult } from "../../src/domain/types";
import { contractFile, listKnowledge } from "../../src/services/store";
import { amendTask, completeStage, startTask } from "../../src/services/workflow";
import { createRepo, type TestRepo } from "../helpers/git-repo";
import { type CheckFields, type ContractFields, clock, contractText, readyContract } from "../helpers/tasks";

const GREETING_TEST = "grep -q hello src/greeting.txt\n";
const CRITERIA = [{ checks: ["probe"], id: "AC-1", text: "The behaviour is proven by its check" }];

let repo: TestRepo;

beforeEach(async () => {
  repo = await createRepo();
});

afterEach(() => {
  repo.dispose();
});

function gate(gates: readonly GateResult[], kind: GateKind): GateResult {
  const found = gates.find((candidate) => candidate.gate === kind);
  if (!found) throw new Error(`No ${kind} gate in ${gates.map((candidate) => candidate.gate).join(", ")}`);
  return found;
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

describe("tdd pack", () => {
  test("red needs failing tests, and green and refactor refuse edited tests", async () => {
    repo.write("src/app.txt", "app\n");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      budget: { attempts: 5 },
      checks: { probe: { run: "sh tests/greeting.sh" } },
      criteria: CRITERIA,
      pack: "tdd",
      scope: ["src/**", "tests/**"],
      title: "Greet the user",
    });
    expect((await startTask(repo.root, id, { clock })).stage).toBe("red");

    repo.write("tests/greeting.sh", GREETING_TEST);
    repo.write("src/greeting.txt", "hello\n");
    const early = await completeStage(repo.root, { clock });
    expect(early.outcome).toBe("failed");
    expect(gate(early.gates, "checks").details).toEqual(["probe should fail but exited with 0"]);

    rmSync(join(repo.root, "src/greeting.txt"));
    const red = await completeStage(repo.root, { clock });
    expect(red).toMatchObject({ next: { stage: "green" }, outcome: "advanced" });
    expect(red.task.record.stageTestHashes).toEqual({ "tests/greeting.sh": sha256(GREETING_TEST) });

    repo.write("tests/greeting.sh", "true\n");
    const weakened = await completeStage(repo.root, { clock });
    expect(weakened.outcome).toBe("failed");
    expect(gate(weakened.gates, "tests-unchanged")).toMatchObject({
      details: ["changed tests/greeting.sh"],
      ok: false,
    });

    rmSync(join(repo.root, "tests/greeting.sh"));
    const deleted = await completeStage(repo.root, { clock });
    expect(gate(deleted.gates, "tests-unchanged")).toMatchObject({ details: ["deleted tests/greeting.sh"], ok: false });

    repo.write("tests/greeting.sh", GREETING_TEST);
    repo.write("src/greeting.txt", "hello\n");
    expect(await completeStage(repo.root, { clock })).toMatchObject({
      next: { stage: "refactor" },
      outcome: "advanced",
    });

    repo.write("tests/extra.test.sh", "true\n");
    repo.write("src/greeting.txt", "hello, world\n");
    const added = await completeStage(repo.root, { clock });
    expect(gate(added.gates, "tests-unchanged")).toMatchObject({ details: ["added tests/extra.test.sh"], ok: false });

    rmSync(join(repo.root, "tests/extra.test.sh"));
    const done = await completeStage(repo.root, { clock });

    expect(done.outcome).toBe("done");
    expect(done.task.record.evidence.map((evidence) => evidence.stage)).toEqual(["red", "green", "refactor"]);
  });
});

describe("tdd pack edge cases", () => {
  test("amend re-freezes the stage's test files when the scope grows", async () => {
    repo.write("lib/old.test.sh", "true\n");
    await repo.commitAll("base");
    const fields: ContractFields = {
      budget: { attempts: 5 },
      checks: { probe: { run: "sh tests/greeting.sh" } },
      criteria: CRITERIA,
      pack: "tdd",
      scope: ["src/**", "tests/**"],
      title: "Greet the user",
    };
    const id = await readyContract(repo, fields);
    await startTask(repo.root, id, { clock });
    repo.write("tests/greeting.sh", GREETING_TEST);
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");

    repo.write(contractFile(id), contractText({ ...fields, scope: [...fields.scope, "lib/**"] }));
    await amendTask(repo.root, id, "The greeting also needs lib", { clock });
    repo.write("src/greeting.txt", "hello\n");
    const green = await completeStage(repo.root, { clock });

    expect(gate(green.gates, "tests-unchanged")).toMatchObject({ details: [], ok: true });
    expect(green.outcome).toBe("advanced");
  });

  test.each<[string, CheckFields, RegExp]>([
    ["times out", { run: "sleep 5", timeout: 0.2 }, /^probe should fail but timed out after \d+ ms$/],
    ["is not installed", { run: "ari-missing-command" }, /^probe should fail but could not run \(exit code 127\)$/],
    ["is not executable", { run: "./src/app.txt" }, /^probe should fail but could not run \(exit code 126\)$/],
    ["crashes", { run: "exec perl -e 'kill 9, $$; sleep 5'" }, /^probe should fail but was killed by a signal$/],
    [
      "crashes as a part of its command",
      { run: "true && perl -e 'kill 11, $$; sleep 5'; exit $?" },
      /^probe should fail but was killed by a signal \(exit code 139\)$/,
    ],
  ])("a check that %s never counts as the failure red expects", async (_name, probe, problem) => {
    repo.write("src/app.txt", "not a program\n");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe },
      criteria: CRITERIA,
      pack: "tdd",
      scope: ["src/**"],
      title: "Wait for the server",
    });
    await startTask(repo.root, id, { clock });

    const red = await completeStage(repo.root, { clock });

    expect(red.outcome).toBe("failed");
    expect(gate(red.gates, "checks").details).toEqual([expect.stringMatching(problem)]);
  });
});

describe("spike pack", () => {
  test("keeps the findings outside the knowledge store", async () => {
    await repo.commitAll("base");
    const id = await readyContract(repo, { pack: "spike", scope: ["src/**"], title: "Explore caching" });
    const started = await startTask(repo.root, id, { clock });
    expect(started.instruction).toContain(`.ari/designs/${id}.md`);

    repo.write(`.ari/designs/${id}.md`, "f".repeat(200));
    const done = await completeStage(repo.root, { clock });

    expect(done.outcome).toBe("done");
    expect(listKnowledge(repo.root)).toEqual([]);
  });
});

describe("tree hash", () => {
  test("done refuses a working tree that git cannot hash before it runs any check", async () => {
    const runs = join(repo.parent, "runs.log");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe: { run: `echo ran >> ${runs}` } },
      criteria: CRITERIA,
      scope: ["src/**"],
      title: "Scratch work",
    });
    await startTask(repo.root, id, { clock });
    mkdirSync(join(repo.root, "src/scratch"), { recursive: true });
    await repo.gitIn(join(repo.root, "src/scratch"), "init", "--quiet");

    const attempt = completeStage(repo.root, { clock });

    await expect(attempt).rejects.toBeInstanceOf(Exit);
    await expect(attempt).rejects.toThrow("src/scratch");
    expect(existsSync(runs)).toBe(false);
  });
});

describe("bugfix pack", () => {
  test("the regression gate passes when the new test fails on the base commit and passes here", async () => {
    const setupLog = join(repo.parent, "setup.log");
    repo.write(".ari/config.json", JSON.stringify({ regression: { setup: [`pwd >> ${setupLog}`] } }));
    repo.write("src/app.txt", "broken\n");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe: { expect: "regression", run: "sh tests/app.sh" } },
      criteria: CRITERIA,
      pack: "bugfix",
      scope: ["src/**", "tests/**"],
      title: "Fix the app",
    });
    expect((await startTask(repo.root, id, { clock })).stage).toBe("reproduce");

    repo.write("tests/app.sh", "grep -q fixed src/app.txt\n");
    expect(await completeStage(repo.root, { clock })).toMatchObject({ next: { stage: "fix" }, outcome: "advanced" });

    repo.write("src/app.txt", "fixed\n");
    const fixed = await completeStage(repo.root, { clock });

    expect(fixed.outcome).toBe("done");
    const regression = gate(fixed.gates, "regression");
    expect(regression.ok).toBe(true);
    expect(regression.checks.map((check) => [check.name, check.expect, check.exitCode, check.ok])).toEqual([
      ["setup[0]", "pass", 0, true],
      ["probe@base", "fail", 1, true],
      ["probe", "pass", 0, true],
    ]);
    const baseDirectory = readFileSync(setupLog, "utf8").trim();
    expect(baseDirectory.startsWith(`${repo.root}/`)).toBe(false);
    expect(existsSync(baseDirectory)).toBe(false);
    expect(await repo.git("worktree", "list", "--porcelain")).not.toContain(baseDirectory);
  });

  test("the base run cannot resolve modules from the working tree", async () => {
    const bun = JSON.stringify(process.execPath);
    repo.write(".gitignore", "node_modules\n");
    repo.write("lib/index.js", "module.exports = { fixed: false };\n");
    await repo.commitAll("base");
    mkdirSync(join(repo.root, "node_modules"));
    symlinkSync("../lib", join(repo.root, "node_modules", "mylib"));
    const id = await readyContract(repo, {
      checks: { probe: { expect: "regression", run: `${bun} tests/app.test.js` } },
      criteria: CRITERIA,
      pack: "bugfix",
      scope: ["lib/**", "tests/**"],
      title: "Fix the library",
    });
    await startTask(repo.root, id, { clock });
    repo.write(
      "tests/app.test.js",
      'console.log(require.resolve("mylib"));\nprocess.exit(require("mylib").fixed ? 0 : 1);\n',
    );
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");

    repo.write("lib/index.js", "module.exports = { fixed: true };\n");
    const fixed = await completeStage(repo.root, { clock });

    const onBase = gate(fixed.gates, "regression").checks.find((check) => check.name === "probe@base");
    expect(onBase?.outputTail).not.toContain(repo.root);
    expect(fixed.outcome).toBe("done");
  });

  test("a test file deleted by the task is also deleted on the base", async () => {
    repo.write("src/app.txt", "broken\n");
    repo.write("tests/app.skip", "skipped until the bug is fixed\n");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe: { expect: "regression", run: "test -f tests/app.skip || grep -q fixed src/app.txt" } },
      criteria: CRITERIA,
      pack: "bugfix",
      scope: ["src/**", "tests/**"],
      title: "Unskip the app test",
    });
    await startTask(repo.root, id, { clock });
    rmSync(join(repo.root, "tests/app.skip"));
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");

    repo.write("src/app.txt", "fixed\n");
    const fixed = await completeStage(repo.root, { clock });

    expect(gate(fixed.gates, "regression")).toMatchObject({ details: [], ok: true });
    expect(fixed.outcome).toBe("done");
  });

  test("an untracked nested repository or directory link among the test files does not break the regression gate", async () => {
    repo.write("src/app.txt", "broken\n");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe: { expect: "regression", run: "sh tests/app.sh" } },
      criteria: CRITERIA,
      pack: "bugfix",
      scope: ["src/**", "tests/**"],
      title: "Fix the app with a fixture repository",
    });
    await startTask(repo.root, id, { clock });
    const nested = join(repo.root, "tests/fixtures/repo");
    repo.write("tests/fixtures/repo/file.txt", "fixture\n");
    await repo.gitIn(nested, "init", "--quiet");
    await repo.gitIn(nested, "add", "file.txt");
    await repo.gitIn(nested, "-c", "user.name=Fixture", "-c", "user.email=f@example.test", "commit", "-qm", "fixture");
    symlinkSync("../src", join(repo.root, "tests/sources"));
    repo.write("tests/app.sh", "grep -q fixed tests/sources/app.txt\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");

    repo.write("src/app.txt", "fixed\n");

    expect((await completeStage(repo.root, { clock })).outcome).toBe("done");
  });

  test("the regression gate applies test files that replace links and files of the base commit", async () => {
    const outside = join(repo.parent, "outside");
    mkdirSync(join(outside, "directory"), { recursive: true });
    const kept = ["copied.sh", "deleted.sh", "directory/copied.sh", "directory/deleted.sh"];
    for (const path of kept) writeFileSync(join(outside, path), "outside the repository\n");
    repo.write("src/app.txt", "broken\n");
    repo.write("tests/parser", "a file that becomes a directory\n");
    repo.write("tests/reader/old.sh", "a directory that becomes a file\n");
    repo.write("tests/kept.sh", "true\n");
    for (const path of ["copied.sh", "deleted.sh", "directory"])
      symlinkSync(join(outside, path), join(repo.root, "tests", path));
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe: { expect: "regression", run: "sh tests/parser/app.sh" } },
      criteria: CRITERIA,
      pack: "bugfix",
      scope: ["src/**", "tests/**"],
      title: "Replace the linked tests",
    });
    await startTask(repo.root, id, { clock });
    for (const path of ["copied.sh", "deleted.sh", "directory", "parser", "reader"]) {
      rmSync(join(repo.root, "tests", path), { recursive: true });
    }
    for (const path of ["copied.sh", "directory/copied.sh", "reader"]) repo.write(`tests/${path}`, "true\n");
    repo.write(
      "tests/parser/app.sh",
      "test ! -L tests/directory && test ! -e tests/deleted.sh && test -f tests/reader || exit 0\ngrep -q fixed src/app.txt\n",
    );
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");
    repo.write("src/app.txt", "fixed\n");

    const fixed = await completeStage(repo.root, { clock });

    expect(gate(fixed.gates, "regression").details).toEqual([]);
    expect(fixed.outcome).toBe("done");
    expect(kept.map((path) => readFileSync(join(outside, path), "utf8"))).toEqual(
      kept.map(() => "outside the repository\n"),
    );
  });

  test("the scope gate sees files that invariants write after the regression gate ran", async () => {
    repo.write("src/app.txt", "broken\n");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe: { expect: "regression", run: "sh tests/app.sh" } },
      criteria: CRITERIA,
      invariants: ["mkdir -p docs && echo reformatted > docs/formatted-by-invariant.md"],
      pack: "bugfix",
      scope: ["src/**", "tests/**"],
      title: "Fix the app while an invariant writes",
    });
    await startTask(repo.root, id, { clock });
    repo.write("tests/app.sh", "grep -q fixed src/app.txt\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");

    repo.write("src/app.txt", "fixed\n");
    const fixed = await completeStage(repo.root, { clock });

    expect(fixed.outcome).toBe("failed");
    expect(gate(fixed.gates, "scope").details).toEqual(["docs/formatted-by-invariant.md"]);
  });

  test("the regression gate fails when the new test also passes on the base commit", async () => {
    repo.write("src/app.txt", "v1\n");
    await repo.commitAll("base");
    const id = await readyContract(repo, {
      checks: { probe: { expect: "regression", run: "sh tests/app.sh" } },
      criteria: CRITERIA,
      pack: "bugfix",
      scope: ["src/**", "tests/**"],
      title: "Fix a bug that is not there",
    });
    await startTask(repo.root, id, { clock });
    repo.write("tests/app.sh", "grep -q v1 src/app.txt\n");
    repo.write("src/app.txt", "v2\n");
    expect((await completeStage(repo.root, { clock })).outcome).toBe("advanced");

    repo.write("src/app.txt", "v1\n");
    const result = await completeStage(repo.root, { clock });

    expect(result.outcome).toBe("failed");
    expect(gate(result.gates, "regression")).toMatchObject({
      details: ["probe@base should fail but exited with 0"],
      ok: false,
    });
    expect(gate(result.gates, "checks").ok).toBe(true);
  });
});
