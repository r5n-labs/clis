import { describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hashContract } from "../../src/domain/contract";
import type { GateVerification } from "../../src/services/verify";
import { ariJson, expectOk, startedTask } from "../helpers/cli";
import { designText, FEATURE_CRITERIA } from "../helpers/design";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import { designPath, signingRepo } from "../helpers/signing";
import { type CheckFields, type ContractFields, contractText } from "../helpers/tasks";
import {
  CHECK,
  CONTRACT_CHANGED,
  changedAfterFinish,
  contractPath,
  DONE_FILE,
  entryOf,
  findingsOf,
  forgeFinishedTask,
  LOCKED_FILE,
  recordPath,
  reopenedProblem,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  TAMPERED,
  withOrigin,
} from "../helpers/verify";
import {
  approvedStages,
  attested,
  FORGED_AT,
  forgeDone,
  forgedTask,
  implementGates,
  LONG_DESIGN,
  passedGate,
  sdlcEvidence,
  stageEvidence,
} from "../helpers/verify-forge";
import {
  basicProbed,
  type CommandProbe,
  commandProbe,
  finishProbed,
  GATE_FILE,
  GATED_PACK,
  GATED_PACK_PATH,
  gatedProbed,
  INVARIANT_FILE,
  NOT_RERUN,
  type ProbedVerify,
  probed,
  probedDone,
  verifyProbed,
} from "../helpers/verify-push";

const OUTSIDE = "docs/readme.md";
const BUILT_FILE = "src/built.txt";
const FEATURE_FILE = "src/feature.txt";
const FEATURE_TITLE = "Add the feature";
const LOCAL_RULE = "Ask the platform team before you rotate the deploy keys on a Friday afternoon";
const STAYS = "local entries stay in this clone";
const FINISHED_FILES = { [DONE_FILE]: "done\n", [INVARIANT_FILE]: "kept\n" };
const NO_REGRESSION_CHECK = "the contract has no check with expect: regression";

const repo = perTestRepo(() => seededRepo(SEED));

function expectNoCommand(verified: ProbedVerify, label: string): void {
  expect(verified.commands, label).toEqual([]);
  expect(verified.gitCalls, label).toEqual([]);
}

function regressionFields(check: string, regression: Record<string, CheckFields>): ContractFields {
  return {
    checks: { ...regression, works: { run: check } },
    criteria: [{ checks: [...Object.keys(regression), "works"], id: "AC-1", text: "The bug is fixed" }],
    pack: "bugfix",
    scope: ["src/**"],
    title: "Fix the app",
  };
}

function featureProbed(): ContractFields {
  return {
    checks: { feature: { run: probed("feature", `test -f ${FEATURE_FILE}`) } },
    criteria: [
      { checks: ["feature"], id: "AC-1", text: "The feature file exists" },
      { checks: ["feature"], id: "AC-2", text: "The feature file is documented" },
    ],
    pack: "feature",
    scope: ["src/**"],
    title: FEATURE_TITLE,
  };
}

async function builtTask(probe: CommandProbe): Promise<string> {
  repo.write(GATED_PACK_PATH, GATED_PACK);
  await repo.commitAll("add the gated pack");
  const id = await startedTask(repo, {
    ...gatedProbed("Build the gated work", "built", BUILT_FILE),
    lock: [LOCKED_FILE],
  });
  repo.write(GATE_FILE, "gate\n");
  repo.write(BUILT_FILE, "built\n");
  await probedDone(repo, probe);
  await repo.commitAll(`build ${id}`);
  return id;
}

describe("plain ari verify keeps every finding that needs no command and starts none", () => {
  test("(a) fails a done task whose contract and record an unpushed commit rewrote", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    const { finish, id } = await finishProbed(repo, probe, basicProbed(), FINISHED_FILES);
    await repo.git("push", "--quiet", "origin", "main");
    forgeFinishedTask(repo.root, id, basicProbed(), probed("forged"));
    rmSync(join(repo.root, DONE_FILE));
    await repo.commitAll("rewrite the finished task");

    const verified = await verifyProbed(repo, probe, []);

    expectNoCommand(verified, "rewritten");
    expect(verified.exitCode).toBe(1);
    expect(verified.report).toMatchObject({ failed: [id], mode: "local", ref: null });
    expect(entryOf(verified.report, id).problems).toContain(CONTRACT_CHANGED);
    expect(entryOf(verified.report, id).problems).toContain(changedAfterFinish(finish, ["contractHash", "evidence"]));
  });

  test("(b) lists a change that no task covers while requireTask is true", async () => {
    const probe = commandProbe(repo);
    editConfig(repo, (config) => {
      config.requireTask = true;
    });
    await repo.commitAll("require a task");
    await withOrigin(repo);
    await repo.git("checkout", "--quiet", "-b", "feature");
    const { id } = await finishProbed(repo, probe, basicProbed(), FINISHED_FILES);
    repo.write(OUTSIDE, "# changed outside every task\n");
    const sneaked = await repo.commitAll("sneak");

    const verified = await verifyProbed(repo, probe, []);

    expectNoCommand(verified, "uncovered");
    expect(verified.exitCode).toBe(1);
    expect(verified.report).toMatchObject({ failed: [], uncovered: [{ commit: sneaked, path: OUTSIDE }] });
    expect(entryOf(verified.report, id).attested).toContainEqual({
      gate: "checks",
      reason: NOT_RERUN,
      stage: "implement",
    });
  });

  test("(c) fails a done task that the working tree reopened or deleted beside another unpushed done task", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    const { finish, id } = await finishProbed(repo, probe, basicProbed(), FINISHED_FILES);
    const other = await finishProbed(repo, probe, basicProbed({ title: "Finish more source" }), {
      "src/second.txt": "second\n",
    });
    const otherSkipped = [attested("checks", "implement", NOT_RERUN), attested("invariants", "implement", NOT_RERUN)];

    rewriteRecord(repo.root, id, (record) => {
      record.status = "active";
    });
    const reopened = await verifyProbed(repo, probe, []);
    await repo.git("checkout", "--", recordPath(id));
    for (const path of [recordPath(id), contractPath(id)]) rmSync(join(repo.root, path), { force: true });
    const deleted = await verifyProbed(repo, probe, []);

    expectNoCommand(reopened, "reopened");
    expect(reopened.exitCode).toBe(1);
    expect(reopened.report.failed).toEqual([id]);
    expect(entryOf(reopened.report, id).problems).toContain(reopenedProblem(id, finish, "active"));
    expect(entryOf(reopened.report, id).attested.filter((entry) => entry.reason === NOT_RERUN)).toEqual([]);
    expect(entryOf(reopened.report, other.id).attested).toEqual(otherSkipped);
    expectNoCommand(deleted, "deleted");
    expect(deleted.exitCode).toBe(1);
    expect(deleted.report.failed).toEqual([id]);
    expect(entryOf(deleted.report, id).problems).toContain(reopenedProblem(id, finish, "deleted"));
    expect(entryOf(deleted.report, id).attested).toEqual([]);
    expect(entryOf(deleted.report, other.id).attested).toEqual(otherSkipped);
  });

  test("(d) fails an unsigned decision while the pushed commits require signing", async () => {
    const probe = commandProbe(repo);
    await signingRepo(repo);
    const fork = await repo.commitAll("require signed decisions");
    await withOrigin(repo);
    const check = probed("works", CHECK);
    const id = await forgedTask(repo, sourceTask({ checks: { works: { run: check } }, pack: "sdlc" }), {}, (task) => {
      repo.write(DONE_FILE, "done\n");
      repo.write(designPath(task), LONG_DESIGN);
      forgeDone(repo.root, task, sdlcEvidence(check), approvedStages("design", "review"));
    });
    await repo.commitAll(`forge ${id}`);

    const verified = await verifyProbed(repo, probe, []);

    expectNoCommand(verified, "unsigned");
    expect(verified.exitCode).toBe(1);
    expect(entryOf(verified.report, id).problems).toContain(
      `the stage decision of "${id}" at ${FORGED_AT} (stage design) carries no signature, but decisions.signing is required at ${short(fork)}`,
    );
  });

  test("(e) and (f) fail an active task's change outside its scope and its change to a locked file", async () => {
    const probe = commandProbe(repo);
    const id = await builtTask(probe);

    repo.write(OUTSIDE, "# Docs, changed outside the scope\n");
    const outside = await verifyProbed(repo, probe, []);
    await repo.git("checkout", "--", OUTSIDE);
    repo.write(LOCKED_FILE, TAMPERED);
    const locked = await verifyProbed(repo, probe, []);

    expectNoCommand(outside, "outside the scope");
    expect(outside.exitCode).toBe(1);
    expect(findingsOf(entryOf(outside.report, id))).toContain(`outside the scope: ${OUTSIDE}`);
    expectNoCommand(locked, "locked");
    expect(locked.exitCode).toBe(1);
    expect(findingsOf(entryOf(locked.report, id))).toContain(`changed ${LOCKED_FILE}`);
  });

  test("(g) fails a structured design that repeats a local entry, which --base leaves out", async () => {
    const probe = commandProbe(repo);
    const fork = await repo.git("rev-parse", "HEAD");
    const id = await startedTask(repo, featureProbed());
    const path = designPath(id);
    repo.write(
      path,
      designText(FEATURE_TITLE, { "Acceptance criteria": FEATURE_CRITERIA, Context: `We know that ${LOCAL_RULE}` }),
    );
    await expectOk(repo, ["approve", id]);
    await probedDone(repo, probe);
    repo.write(FEATURE_FILE, "feature\n");
    await probedDone(repo, probe);
    await repo.commitAll(`implement ${id}`);
    const local = (await ariJson<{ entry: { id: string } }>(repo, ["note", "--local", LOCAL_RULE])).entry.id;

    const verified = await verifyProbed(repo, probe, []);
    const ranged = await verifyProbed(repo, probe, ["--base", fork]);

    expectNoCommand(verified, "local copy");
    expect(verified.exitCode).toBe(1);
    const artifact = entryOf(verified.report, id).gates.find((gate) => gate.gate === "artifact");
    expect(artifact).toMatchObject({ current: false, ok: false, recorded: true });
    expect(artifact?.details).toContain(`${path} repeats the text of the local entry ${local}; ${STAYS}`);
    expect(ranged.exitCode).toBe(0);
    expect(entryOf(ranged.report, id).gates.find((gate) => gate.gate === "artifact")).toMatchObject({ ok: true });
    expect(ranged.commands).toEqual(["feature"]);
  });

  test("(h) fails a passed regression gate whose frozen contract has no regression check, as --base does", async () => {
    const probe = commandProbe(repo);
    await withOrigin(repo);
    const fork = await repo.git("rev-parse", "HEAD");
    const check = probed("works", CHECK);
    const id = await startedTask(
      repo,
      regressionFields(check, { probe: { expect: "regression", run: probed("bug") } }),
    );
    const unchecked = contractText(regressionFields(check, {}));
    writeFileSync(join(repo.root, contractPath(id)), unchecked);
    rewriteRecord(repo.root, id, (record) => {
      record.contractHash = hashContract(unchecked);
    });
    await repo.commitAll(`start ${id} without a regression check`);
    repo.write(DONE_FILE, "done\n");
    forgeDone(repo.root, id, [
      stageEvidence("reproduce", [passedGate("checks", "0 checks"), passedGate("scope")]),
      stageEvidence("fix", [passedGate("regression"), ...implementGates(check)]),
    ]);
    await repo.commitAll(`forge ${id}`);

    const verified = await verifyProbed(repo, probe, []);
    const ranged = await verifyProbed(repo, probe, ["--base", fork]);

    expectNoCommand(verified, "no regression check");
    expect(verified.exitCode).toBe(1);
    expect(verified.report.failed).toEqual([id]);
    const unproven: GateVerification = {
      current: false,
      details: [NO_REGRESSION_CHECK],
      gate: "regression",
      ok: false,
      recorded: true,
    };
    expect(entryOf(verified.report, id).gates).toContainEqual(unproven);
    expect(entryOf(verified.report, id).attested).toEqual([attested("checks", "fix", NOT_RERUN)]);
    expect(ranged.exitCode).toBe(1);
    expect(ranged.report.failed).toEqual([id]);
    expect(entryOf(ranged.report, id).gates).toContainEqual(unproven);
    expect(ranged.commands).toEqual(["works"]);
  });
});
