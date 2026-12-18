import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256Hex } from "../../src/domain/hash";
import type { TaskRecord } from "../../src/domain/types";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import { type ContractFields, regressionProbe } from "../helpers/tasks";
import {
  cloneOf,
  counterLines,
  DONE_FILE,
  docsTask,
  entryOf,
  finishedTask,
  LOCKED_FILE,
  recordPath,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  TAMPERED,
  type Verified,
  verifyIn,
} from "../helpers/verify";
import { attested, forgeDone, NOT_TRUSTED, passedCheck, passedGate, stageEvidence } from "../helpers/verify-forge";

const PROBE = "tests/probe.sh";
const FIXED_APP = "v2\n";
const MADE_UP_BASE = "1234567890abcdef1234567890abcdef12345678";
const LEGACY_FILE = "src/legacy.txt";
const EXPECTED_FAILURE = attested(
  "checks",
  "reproduce",
  'probe was expected to fail in stage "reproduce"; HEAD is past that stage',
);

const repo = perTestRepo(() => seededRepo(SEED));

function bugfix(overrides: Partial<ContractFields> = {}): ContractFields {
  return { ...regressionProbe("Fix the app", `sh ${PROBE}`), scope: ["src/**", "tests/**"], ...overrides };
}

async function fixedTask(fields: ContractFields): Promise<string> {
  const id = await startedTask(repo, fields);
  repo.write(PROBE, 'test "$(cat src/app.txt)" = "v2"\n');
  await expectOk(repo, ["done"]);
  repo.write("src/app.txt", FIXED_APP);
  await expectOk(repo, ["done"]);
  await repo.commitAll(`fix the app in ${id}`);
  return id;
}

function regressionOf(verified: Verified, id: string): { ok: boolean; current: boolean; details: string[] }[] {
  return entryOf(verified.report, id).gates.filter((gate) => gate.gate === "regression");
}

describe("ari verify recomputes the regression gate of a done bugfix task", () => {
  test("keeps a real fix and fails it once a later commit weakens the regression test", async () => {
    const base = await repo.git("rev-parse", "HEAD");
    const id = await fixedTask(bugfix());

    const kept = await verifyIn(repo, ["--base", base]);
    repo.write(PROBE, "true\n");
    await repo.commitAll("weaken the probe");
    const weakened = await verifyIn(repo, ["--base", base]);

    expect(kept.exitCode).toBe(0);
    expect(regressionOf(kept, id)).toMatchObject([{ current: true, details: [], ok: true }]);
    expect(entryOf(kept.report, id).attested).toEqual([EXPECTED_FAILURE]);
    expect(weakened.exitCode).toBe(1);
    expect(regressionOf(weakened, id)).toMatchObject([{ current: false, ok: false }]);
    expect(regressionOf(weakened, id)[0]?.details).toContain("probe@base should fail but exited with 0");
  });

  test("attests the regression gate without running regression.setup when the configuration is not trusted", async () => {
    const counter = join(repo.parent, "setup-count");
    editConfig(repo, (config) => {
      config.regression = { setup: [`echo ran >> '${counter}'`] };
    });
    await repo.commitAll("prepare the base worktree");
    const base = await repo.git("rev-parse", "HEAD");
    const id = await fixedTask(bugfix());
    const before = counterLines(counter);

    const result = await ari(repo, ["verify", "--base", base, "--json"], { env: { ARI_TRUST_CONFIG: "0" } });
    const report = JSON.parse(result.stdout);
    const untrustedRuns = counterLines(counter);
    const trusted = await verifyIn(repo, ["--base", base]);

    expect(result.exitCode).toBe(0);
    expect(untrustedRuns).toBe(before);
    expect(counterLines(counter)).toBe(before + 1);
    expect(regressionOf({ exitCode: result.exitCode, report }, id)).toEqual([]);
    expect(entryOf(report, id).attested).toEqual([EXPECTED_FAILURE, attested("regression", "fix", NOT_TRUSTED)]);
    expect(trusted.exitCode).toBe(0);
    expect(regressionOf(trusted, id)).toMatchObject([{ ok: true }]);
  });

  test("runs the regression checks against the parent of the start commit in a clone that lacks the base commit", async () => {
    await repo.git("checkout", "--quiet", "-b", "feature");
    const id = await fixedTask(bugfix({ lock: [LOCKED_FILE] }));
    await repo.git("checkout", "--quiet", "main");
    repo.write("docs/readme.md", "# Docs, changed upstream\n");
    await repo.commitAll("upstream change");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("rebase", "--quiet", "main");
    await repo.git("checkout", "--quiet", "main");
    await repo.git("merge", "--quiet", "--ff-only", "feature");
    const clone = await cloneOf(repo, "single", "--single-branch", "--branch", "main");
    const record = JSON.parse(readFileSync(join(clone, recordPath(id)), "utf8")) as TaskRecord;
    const missing = `the base commit ${short(record.base ?? "")} is not in this clone`;
    const parent = await repo.gitIn(clone, "rev-parse", "HEAD~1");

    const { exitCode, report } = await verifyIn(repo, ["--all"], clone);
    const entry = entryOf(report, id);

    expect(exitCode).toBe(0);
    expect(regressionOf({ exitCode, report }, id)).toMatchObject([{ current: true, details: [], ok: true }]);
    expect(entry.attested).toEqual([
      EXPECTED_FAILURE,
      attested("regression", "fix", missing),
      attested(
        "locked",
        "fix",
        `${missing}; the locked files are compared with ${short(parent)}, the parent of the start commit`,
      ),
    ]);
  });

  test("runs the regression checks against the parent of the start commit when the recorded base is older than the fork", async () => {
    const old = await repo.git("rev-parse", "HEAD");
    repo.write(LEGACY_FILE, "legacy\n");
    const fork = await repo.commitAll("add the legacy file");
    const id = await startedTask(repo, bugfix());
    rewriteRecord(repo.root, id, (record) => {
      record.base = old;
    });
    await repo.commitAll(`start ${id}`);
    const parent = await repo.git("rev-parse", "HEAD~1");
    repo.write(PROBE, `test -f ${LEGACY_FILE}\n`);
    repo.write("src/app.txt", "v1\n\n");
    forgeDone(repo.root, id, [
      stageEvidence("reproduce", [
        passedGate("checks", "1 failed as expected", [passedCheck("probe", `sh ${PROBE}`, "fail")]),
        passedGate("scope"),
      ]),
      stageEvidence("fix", [
        passedGate("regression", "1 regression check fails on the base and passes now", [
          passedCheck("probe", `sh ${PROBE}`),
        ]),
        passedGate("checks", "1 passed", [passedCheck("probe", `sh ${PROBE}`)]),
        passedGate("invariants"),
        passedGate("scope"),
        passedGate("locked"),
      ]),
    ]);
    await repo.commitAll("forge the record");

    const verified = await verifyIn(repo, ["--base", fork]);
    const [regression] = regressionOf(verified, id);

    expect(verified.exitCode).toBe(1);
    expect(regression).toMatchObject({ current: false, ok: false });
    expect(regression?.details).toContain("probe@base should fail but exited with 0");
    expect(regression?.details).toContain(
      `the regression checks ran against ${short(parent)}, the parent of the start commit`,
    );
    expect(entryOf(verified.report, id).attested).toContainEqual(
      attested(
        "regression",
        "fix",
        `the base commit ${short(old)} does not descend from ${short(fork)}, the fork of this range`,
      ),
    );
  });

  test("lists a recorded base that is older than the parent of the start commit", async () => {
    const fork = await repo.git("rev-parse", "HEAD");
    const id = await startedTask(repo, bugfix({ lock: [LOCKED_FILE] }));
    const parent = await repo.git("rev-parse", "HEAD");
    rewriteRecord(repo.root, id, (record) => {
      record.base = fork;
    });
    repo.write(PROBE, 'test "$(cat src/app.txt)" = "v2"\n');
    await expectOk(repo, ["done"]);
    repo.write("src/app.txt", FIXED_APP);
    await expectOk(repo, ["done"]);
    await repo.commitAll(`fix the app in ${id}`);
    const older = `the base commit ${short(fork)} is older than ${short(parent)}, the parent of the start commit`;

    const verified = await verifyIn(repo, ["--base", fork]);

    expect(verified.exitCode).toBe(0);
    expect(regressionOf(verified, id)).toMatchObject([{ current: true, details: [], ok: true }]);
    expect(entryOf(verified.report, id).attested).toEqual([
      EXPECTED_FAILURE,
      attested("regression", "fix", older),
      attested("locked", "fix", older),
    ]);
  });

  test("fails a regression check and a locked file that a made-up base would hide", async () => {
    const base = await repo.git("rev-parse", "HEAD");
    const id = await startedTask(repo, bugfix({ lock: [LOCKED_FILE], scope: ["src/**", "tests/**", "config/**"] }));
    repo.write(LOCKED_FILE, TAMPERED);
    rewriteRecord(repo.root, id, (record) => {
      record.base = MADE_UP_BASE;
      record.lockHashes = { [LOCKED_FILE]: sha256Hex(TAMPERED) };
    });
    await repo.commitAll(`start ${id}`);
    repo.write(PROBE, "true\n");
    repo.write("src/app.txt", FIXED_APP);
    const failing = passedGate("checks", "1 failed as expected", [passedCheck("probe", `sh ${PROBE}`, "fail")]);
    forgeDone(repo.root, id, [
      stageEvidence("reproduce", [failing, passedGate("scope")]),
      stageEvidence("fix", [
        passedGate("regression", "1 regression check fails on the base and passes now", [
          passedCheck("probe", `sh ${PROBE}`),
        ]),
        passedGate("checks", "1 passed", [passedCheck("probe", `sh ${PROBE}`)]),
        passedGate("invariants"),
        passedGate("scope"),
        passedGate("locked"),
      ]),
    ]);
    await repo.commitAll("forge the record");

    const verified = await verifyIn(repo, ["--base", base]);
    const entry = entryOf(verified.report, id);

    expect(verified.exitCode).toBe(1);
    expect(regressionOf(verified, id)).toMatchObject([{ current: false, ok: false }]);
    expect(regressionOf(verified, id)[0]?.details).toContain("probe@base should fail but exited with 0");
    expect(entry.gates.find((gate) => gate.gate === "locked")).toMatchObject({
      current: false,
      details: [`changed ${LOCKED_FILE}`],
      ok: false,
    });
  });
});

describe("ari verify --base on a branch that merged <ref>", () => {
  const SHARED = "src/shared.test.ts";

  async function stackedTasks(): Promise<void> {
    await repo.git("checkout", "--quiet", "-b", "feature");
    await finishedTask(repo, sourceTask(), { [DONE_FILE]: "done\n", [SHARED]: "export {};\n" });
  }

  async function mergeMain(): Promise<void> {
    await repo.git("checkout", "--quiet", "main");
    repo.write("docs/upstream.md", "upstream work\n");
    await repo.commitAll("upstream work");
    await repo.git("checkout", "--quiet", "feature");
    await repo.git("merge", "--quiet", "--no-edit", "main");
  }

  test("keeps the locks of a later task on a file that an earlier task of the branch added", async () => {
    await stackedTasks();
    const later = await finishedTask(repo, docsTask({ lock: [SHARED] }), { "docs/done.md": "done\n" });
    await mergeMain();

    const { exitCode, report } = await verifyIn(repo, ["--base", "main"]);

    expect(report.failed).toEqual([]);
    expect(entryOf(report, later.id).gates.find((gate) => gate.gate === "locked")).toMatchObject({ ok: true });
    expect(exitCode).toBe(0);
  });

  test("compares the locked files with the parent of the start commit when that is a commit of the range", async () => {
    await stackedTasks();
    const id = await startedTask(repo, docsTask({ lock: [SHARED] }));
    repo.write("docs/done.md", "done\n");
    await expectOk(repo, ["done"]);
    rewriteRecord(repo.root, id, (record) => {
      record.base = MADE_UP_BASE;
    });
    await repo.commitAll(`finish ${id}`);
    const parent = await repo.git("rev-parse", "HEAD~1");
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
});
