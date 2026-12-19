import { describe, expect, test } from "bun:test";
import { parseConfig } from "../../src/domain/config";
import { availablePacks, gatesHash } from "../../src/domain/packs";
import type { GateResult, TaskRecord } from "../../src/domain/types";
import { addNote } from "../../src/services/workflow";
import { ari, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig } from "../helpers/run";
import type { ContractFields } from "../helpers/tasks";
import {
  CHECK,
  DONE_FILE,
  entryOf,
  rewriteRecord,
  SEED,
  short,
  sourceTask,
  type Verified,
  verifyIn,
} from "../helpers/verify";
import {
  APPROVER,
  approvalOf,
  approvedEvent,
  approvedStages,
  attested,
  attestedApprovals,
  type Extras,
  FORGED_AT,
  forgeDone,
  forgedTask,
  implementGates,
  LONG_DESIGN,
  passedCheck,
  passedGate,
  recordOf,
  sdlcEvidence,
  stageEvidence,
} from "../helpers/verify-forge";

const DESIGN_APPROVAL =
  'the evidence of stage "design" records a passed approval gate, but the record holds no approval of that stage';
const REVIEW_APPROVAL =
  'the evidence of stage "review" records a review that a person approved, but the record holds no approval of that stage';
const REVIEW_COMMAND = "sh tools/review.sh";
const JUDGE = "judge";
const UNKNOWN_GATES = "e".repeat(64);
const TRUE_REVIEW = passedGate("review", "the review command passed", [passedCheck("review", "true")]);

const repo = perTestRepo(() => seededRepo({ ...SEED, "tools/review.sh": "exit 0\n" }));

function designOf(id: string): string {
  return `.ari/designs/${id}.md`;
}

function forgedSdlc(review?: GateResult, extras: Extras = {}): Promise<string> {
  return forgedTask(repo, sourceTask({ pack: "sdlc" }), { [DONE_FILE]: "done\n" }, (id) =>
    forgeDone(repo.root, id, sdlcEvidence(CHECK, review), extras),
  );
}

function expectCaseB(verified: Verified, id: string, mode: string): void {
  const entry = entryOf(verified.report, id);
  expect(verified.exitCode, mode).toBe(1);
  expect(entry.problems, mode).toEqual(expect.arrayContaining([DESIGN_APPROVAL, REVIEW_APPROVAL]));
  expect(
    entry.gates.filter((gate) => gate.gate === "artifact"),
    mode,
  ).toMatchObject([{ current: false, details: [`${designOf(id)} does not exist`], ok: false, recorded: true }]);
}

async function headCommit(): Promise<string> {
  return repo.git("rev-parse", "HEAD");
}

function sdlcGatesHash(): string {
  const pack = availablePacks([]).find((candidate) => candidate.name === "sdlc");
  if (pack === undefined) throw new Error("the sdlc pack is not built in");
  return gatesHash(pack, parseConfig(JSON.parse(repo.read(".ari/config.json"))));
}

async function startedWith(fields: ContractFields, change: (record: TaskRecord) => void): Promise<string> {
  const id = await startedTask(repo, fields);
  rewriteRecord(repo.root, id, change);
  await repo.commitAll(`start ${id}`);
  return id;
}

async function forgedReview(id: string): Promise<void> {
  repo.write(DONE_FILE, "done\n");
  repo.write(designOf(id), LONG_DESIGN);
  forgeDone(repo.root, id, sdlcEvidence(CHECK, TRUE_REVIEW), approvedStages("design"));
  await repo.commitAll("forge the record");
}

async function finishSdlc(id: string, approveReview: boolean): Promise<void> {
  repo.write(designOf(id), LONG_DESIGN);
  await expectOk(repo, ["approve", id]);
  await expectOk(repo, ["done"]);
  repo.write(DONE_FILE, "done\n");
  await expectOk(repo, ["done"]);
  if (approveReview) await expectOk(repo, ["approve", id]);
  await expectOk(repo, ["done"]);
  await repo.commitAll(`finish ${id}`);
}

describe("ari verify on the gates that people pass", () => {
  test("fails a hand-written done sdlc record without approvals or a design in every mode", async () => {
    const base = await headCommit();
    const id = await forgedSdlc();

    const local = await verifyIn(repo, []);
    await repo.commitAll("forge the record");
    const ranged = await verifyIn(repo, ["--base", base]);
    const all = await verifyIn(repo, ["--all"]);

    expect([local, ranged, all].map((verified) => verified.report.failed)).toEqual([[id], [id], [id]]);
    expectCaseB(local, id, "local");
    expectCaseB(ranged, id, "--base");
    expectCaseB(all, id, "--all");
  });

  test("keeps the review a person's when the forged gate carries a check named review", async () => {
    const base = await headCommit();
    const id = await forgedSdlc(TRUE_REVIEW, approvedStages("design"));
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(REVIEW_APPROVAL);
    expect(entryOf(report, id).problems).not.toContain(DESIGN_APPROVAL);
  });

  test("fails a review gate whose evidence names another reviewer than the configuration", async () => {
    editConfig(repo, (config) => {
      config.review = { command: REVIEW_COMMAND };
    });
    await repo.commitAll("review with a command");
    const base = await headCommit();
    const id = await forgedSdlc(TRUE_REVIEW, approvedStages("design"));
    const started = recordOf(repo, id).base ?? "";
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(
      `the evidence of stage "review" records a review by the review command "true", but the configuration at ${short(started)} reviews with the review command "${REVIEW_COMMAND}"`,
    );
  });

  test("fails an approval that has no approved event in the history", async () => {
    const base = await headCommit();
    const id = await forgedSdlc(undefined, { approvals: [approvalOf("design"), approvalOf("review")] });
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);
    const { problems } = entryOf(report, id);

    expect(exitCode).toBe(1);
    expect(problems).toEqual(
      expect.arrayContaining(
        ["design", "review"].map(
          (stage) =>
            `the approval of stage "${stage}" by ${APPROVER} at ${FORGED_AT} has no approved event in the history`,
        ),
      ),
    );
    expect(problems).not.toContain(DESIGN_APPROVAL);
    expect(problems).not.toContain(REVIEW_APPROVAL);
  });

  test("passes a real sdlc task and lists each approval as attested", async () => {
    const base = await headCommit();
    const id = await startedTask(repo, sourceTask({ pack: "sdlc" }));
    await finishSdlc(id, true);
    const record = recordOf(repo, id);

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);
    const text = await ari(repo, ["verify", "--base", base]);

    expect(exitCode).toBe(0);
    expect(record.approvals.map((approval) => approval.stage)).toEqual(["design", "review"]);
    expect(entryOf(report, id).attested).toEqual(attestedApprovals(record));
    expect(text.stdout).toContain(
      `  attested: approval (design): approved by ${APPROVER} at ${record.approvals[0]?.at}; the approval is not signed`,
    );
  });

  test("keeps a review command that a later commit changed, judging it by the configuration the task ran under", async () => {
    editConfig(repo, (config) => {
      config.review = { command: REVIEW_COMMAND };
    });
    await repo.commitAll("review with a command");
    const base = await headCommit();
    const id = await startedTask(repo, sourceTask({ pack: "sdlc" }));
    await finishSdlc(id, false);
    editConfig(repo, (config) => {
      config.review = { command: "sh tools/stricter-review.sh" };
    });
    await repo.commitAll("review with a stricter command");

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);
    const entry = entryOf(report, id);

    expect(exitCode).toBe(0);
    expect(entry.problems).toEqual([]);
    expect(entry.attested).toContainEqual(
      attested("review", "review", `the verdict of the review command "${REVIEW_COMMAND}" is not recomputed`),
    );
  });

  test("accepts the verdict of the configured review agent and lists it as attested", async () => {
    editConfig(repo, (config) => {
      config.agents = { [JUDGE]: { command: ["sh", "-c", "true", JUDGE, "{prompt}"], roles: ["review"] } };
      config.review = { agent: JUDGE, command: null };
    });
    await repo.commitAll("review with an agent");
    const base = await headCommit();
    const review = passedGate("review", `the review agent ${JUDGE} passed the change`, [
      passedCheck(`review:${JUDGE}`, `sh -c true ${JUDGE} {prompt}`),
    ]);
    const id = await forgedSdlc(review, approvedStages("design"));
    repo.write(designOf(id), LONG_DESIGN);
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);
    const entry = entryOf(report, id);

    expect(exitCode).toBe(0);
    expect(entry.problems).toEqual([]);
    expect(entry.attested).toEqual([
      ...attestedApprovals(recordOf(repo, id)),
      attested("review", "review", `the verdict of the review agent "${JUDGE}" is not recomputed`),
    ]);
  });

  test("keeps a review a person's when the record's base names a side branch that reviews with a command", async () => {
    await repo.git("checkout", "--quiet", "-b", "side");
    editConfig(repo, (config) => {
      config.review = { command: "true" };
    });
    const side = await repo.commitAll("review with true on a side branch");
    await repo.git("checkout", "--quiet", "main");
    const base = await headCommit();
    const id = await startedWith(sourceTask({ pack: "sdlc" }), (record) => {
      record.base = side;
      record.gatesHash = UNKNOWN_GATES;
    });
    await forgedReview(id);

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(REVIEW_APPROVAL);
  });

  test("keeps a review a person's when the record's base is older than the fork and reviews with a command", async () => {
    editConfig(repo, (config) => {
      config.review = { command: "true" };
    });
    const old = await repo.commitAll("review with true");
    const oldGates = sdlcGatesHash();
    editConfig(repo, (config) => {
      config.review = { command: null };
    });
    const fork = await repo.commitAll("a person reviews again");
    await repo.git("checkout", "--quiet", "-b", "feature");
    const id = await startedWith(sourceTask({ pack: "sdlc" }), (record) => {
      record.base = old;
      record.gatesHash = oldGates;
    });
    await forgedReview(id);

    const { exitCode, report } = await verifyIn(repo, ["--base", fork]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(REVIEW_APPROVAL);
  });

  test("holds a record to the gates of its base when only the base commit has the frozen gates hash", async () => {
    const id = await startedTask(repo, sourceTask({ pack: "sdlc" }));
    editConfig(repo, (config) => {
      config.testGlobs = ["spec/**"];
    });
    await repo.commitAll(`start ${id} and change the test globs`);
    repo.write(DONE_FILE, "done\n");
    repo.write(designOf(id), LONG_DESIGN);
    forgeDone(
      repo.root,
      id,
      [
        stageEvidence("design", [passedGate("artifact")]),
        stageEvidence("implement", [passedGate("criteria"), ...implementGates(CHECK)]),
        stageEvidence("review", [passedGate("review"), ...implementGates(CHECK)]),
      ],
      approvedStages("review"),
    );
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(
      'the evidence of stage "design" records the gates [artifact], but the pack runs [artifact, approval]',
    );
  });

  test("decides whose review it was from the fork's configuration when no commit holds the frozen gates", async () => {
    const base = await headCommit();
    await repo.git("checkout", "--quiet", "-b", "feature");
    editConfig(repo, (config) => {
      config.review = { command: "true" };
    });
    await repo.commitAll("review with true inside the range");
    const id = await startedWith(sourceTask({ pack: "sdlc" }), (record) => {
      record.gatesHash = UNKNOWN_GATES;
    });
    await forgedReview(id);

    const { exitCode, report } = await verifyIn(repo, ["--base", base]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toContain(REVIEW_APPROVAL);
  });

  test("fails a record that leaves out the design and people gates under a gates hash no commit holds", async () => {
    const id = await startedWith(sourceTask({ pack: "sdlc" }), (record) => {
      record.gatesHash = UNKNOWN_GATES;
    });
    repo.write(DONE_FILE, "done\n");
    forgeDone(repo.root, id, [
      stageEvidence("design", []),
      stageEvidence("implement", [passedGate("criteria"), ...implementGates(CHECK)]),
      stageEvidence("review", implementGates(CHECK)),
    ]);
    await repo.commitAll("forge the record");

    const { exitCode, report } = await verifyIn(repo, ["--all"]);

    expect(exitCode).toBe(1);
    expect(entryOf(report, id).problems).toEqual(
      expect.arrayContaining(
        [
          ["design", "artifact"],
          ["design", "approval"],
          ["review", "review"],
        ].map(
          ([stage, kind]) =>
            `the evidence of stage "${stage}" lacks a passed ${kind} gate that the pack "sdlc" defines at every commit that verify reads`,
        ),
      ),
    );
  });

  test("lists nothing for a done sdlc task that only gained a note since the fork", async () => {
    const id = await startedTask(repo, sourceTask({ pack: "sdlc" }));
    await finishSdlc(id, true);
    const fork = await headCommit();
    await addNote(repo.root, "The design held up", { task: id });
    await repo.commitAll("note on the finished task");

    const { exitCode, report } = await verifyIn(repo, ["--base", fork]);

    expect(exitCode).toBe(0);
    expect(entryOf(report, id)).toMatchObject({ attested: [], gates: [], problems: [] });
  });

  test("keeps a line break in an approver's name inside its line of the text report", async () => {
    const base = await headCommit();
    const by = `${APPROVER}\nok another-task (review)`;
    const stages = ["design", "review"];
    const id = await forgedSdlc(undefined, {
      approvals: stages.map((stage) => ({ ...approvalOf(stage), by })),
      events: stages.map((stage) => ({ ...approvedEvent(stage), by })),
    });
    repo.write(designOf(id), LONG_DESIGN);
    await repo.commitAll("forge the record");

    const text = await ari(repo, ["verify", "--base", base]);
    const lines = text.stdout.split("\n");

    expect(lines.filter((line) => line.startsWith("ok "))).toEqual([`ok ${id} (review)`]);
    expect(lines).toContain(
      `  attested: approval (design): approved by ${APPROVER}\\u000aok another-task (review) at ${FORGED_AT}; the approval is not signed`,
    );
  });
});
