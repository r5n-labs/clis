import { describe, expect, test } from "bun:test";
import { hashContract } from "../../src/domain/contract";
import type { Approval } from "../../src/domain/types";
import { type AriResult, ari, ariJson, expectOk, startedTask } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import {
  approveDesign,
  DESIGN,
  designPath,
  expectDecided,
  FLOW_TIMEOUT_MS,
  finishSigned,
  forgeApproval,
  NO_VALID_SIGNATURE,
  REVIEW,
  sdlcTask,
  signaturesOf,
  signingRepo,
} from "../helpers/signing";
import { contractText } from "../helpers/tasks";
import { DONE_FILE, entryOf, findingsOf, rewriteRecord, SEED, sourceTask, verifyIn } from "../helpers/verify";
import {
  approvedStages,
  forgeDone,
  LONG_DESIGN,
  passedGate,
  recordOf,
  sdlcEvidence,
  stageEvidence,
} from "../helpers/verify-forge";

type DoneDocument = { outcome: string; gates: { gate: string; ok: boolean; summary: string }[] };
type ErrorDocument = { error: { _tag: string; message: string } };

const BASE_BRANCH = "main";
const QUESTION = "attempt budget exhausted";
const ANSWER = "Try the smaller fix";
const REASON = "Widen the scope to the docs";
const SOURCE_SCOPE = 'scope: ["src/**"]';
const WIDE_SCOPE = 'scope: ["src/**","docs/**"]';
const EVERYTHING_SCOPE = 'scope: ["**"]';
const SCOPE_LINE = /^scope: .*$/m;
const OUTSIDE_FILE = "docs/readme.md";
const UNACCEPTED_FILE = "tools/extra.sh";
const WITHDRAWN = "was withdrawn by the contract change accepted at";
const MISMATCHED_CONTRACT = "does not match the signed payload: contractHash";

const repo = perTestRepo(() => seededRepo(SEED));

function contractPath(id: string): string {
  return `.ari/tasks/${id}.md`;
}

function setScope(id: string, scope: string): void {
  repo.write(contractPath(id), repo.read(contractPath(id)).replace(SCOPE_LINE, scope));
}

function widenScope(id: string): void {
  setScope(id, WIDE_SCOPE);
}

function weakenContract(id: string): void {
  setScope(id, EVERYTHING_SCOPE);
  const weakened = repo.read(contractPath(id));
  rewriteRecord(repo.root, id, (record) => {
    record.contractHash = hashContract(weakened);
  });
}

function stageDecision(id: string, stage: string): string {
  const approval = recordOf(repo, id).approvals.find((candidate) => candidate.stage === stage);
  if (approval === undefined) throw new Error(`${id} has no approval of stage ${stage}`);
  return `the stage decision of "${id}" at ${approval.at} (stage ${stage})`;
}

function contractDecision(id: string): string {
  const accepted = recordOf(repo, id).history.findLast((event) => event.type === "amended");
  if (accepted === undefined) throw new Error(`${id} has no accepted contract change`);
  return `the contract decision of "${id}" at ${accepted.at}`;
}

async function readySourceTask(): Promise<string> {
  const fields = sourceTask();
  const created = await ariJson<{ id: string; contractPath: string }>(repo, ["task", "--new", fields.title]);
  repo.write(created.contractPath, contractText(fields));
  await repo.commitAll(`contract ${created.id}`);
  await expectOk(repo, ["task", created.id, "--ready"]);
  return created.id;
}

function failure(result: AriResult): ErrorDocument["error"] {
  return (JSON.parse(result.stdout) as ErrorDocument).error;
}

async function onFeatureBranch(): Promise<void> {
  await signingRepo(repo);
  await repo.commitAll("require signed decisions");
  await repo.git("checkout", "--quiet", "-b", "feature");
}

function noSignature(id: string, kind: string, at: string, stage?: string): string {
  const where = stage === undefined ? "" : ` (stage ${stage})`;
  return `the ${kind} decision of "${id}" at ${at}${where} carries no signature, but decisions.signing is required at ${BASE_BRANCH}`;
}

function passedUnsigned(id: string, stage: string): string {
  return `stage ${stage} of "${id}" passed without a signed approval made after its last accepted change`;
}

async function withdrawnApproval(id: string): Promise<Approval> {
  await approveDesign(repo, id);
  const approval = recordOf(repo, id).approvals.at(-1);
  if (approval === undefined) throw new Error("the design approval was not recorded");
  widenScope(id);
  await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);
  rewriteRecord(repo.root, id, (record) => {
    record.approvals.push(approval);
  });
  return approval;
}

describe("a replayed decision with decisions.signing required", () => {
  test(
    "keeps an approval that a contract change withdrew from counting again, locally and in CI",
    async () => {
      await onFeatureBranch();
      const id = await sdlcTask(repo);
      const approval = await withdrawnApproval(id);

      const done = await ariJson<DoneDocument>(repo, ["done"]);
      await repo.commitAll("replay the design approval");
      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);

      expect(done.outcome).toBe("waiting");
      expect(done.gates.find((gate) => gate.gate === "approval")?.summary).toContain(NO_VALID_SIGNATURE);
      expect(verified.exitCode).toBe(1);
      expect(entryOf(verified.report, id).problems).toContainEqual(
        expect.stringContaining(`the stage decision of "${id}" at ${approval.at} (stage design) ${WITHDRAWN}`),
      );
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "fails a forged pass of a stage whose only approval a contract change withdrew",
    async () => {
      await onFeatureBranch();
      const id = await sdlcTask(repo);
      await withdrawnApproval(id);
      rewriteRecord(repo.root, id, (record) => {
        const evidence = stageEvidence(DESIGN, [passedGate("artifact"), passedGate("approval")]);
        record.evidence.push(evidence);
        record.history.push({ at: evidence.at, by: null, detail: null, stage: DESIGN, type: "advanced" });
        record.stage = 1;
      });
      await repo.commitAll("forge the design pass");

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const problems = entryOf(verified.report, id).problems;

      expect(verified.exitCode).toBe(1);
      expect(problems).toContain(passedUnsigned(id, DESIGN));
      expect(problems).toContainEqual(expect.stringContaining(WITHDRAWN));
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "fails an answer that the agent appended again after a second block with the same question",
    async () => {
      await onFeatureBranch();
      const id = await sdlcTask(repo);
      await expectOk(repo, ["task", id, "--block", QUESTION]);
      await expectDecided(repo, ["approve", id, "--answer", ANSWER]);
      await expectOk(repo, ["task", id, "--block", QUESTION]);
      const at = new Date().toISOString();
      rewriteRecord(repo.root, id, (record) => {
        const first = record.history.find((event) => event.type === "resolved");
        if (first === undefined) throw new Error("the first answer was not recorded");
        record.status = "active";
        record.question = null;
        record.history.push({ ...first, at });
        record.signatures = [...signaturesOf(record), ...signaturesOf(record)];
      });

      const done = await ari(repo, ["done", "--json"]);
      await repo.commitAll("replay the answer");
      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);

      expect(done.exitCode).toBe(1);
      expect(failure(done)._tag).toBe("DecisionUnsigned");
      expect(failure(done).message).toContain(`the answer decision of "${id}" at ${at}`);
      expect(verified.exitCode).toBe(1);
      expect(entryOf(verified.report, id).problems).toContain(noSignature(id, "answer", at));
    },
    FLOW_TIMEOUT_MS,
  );
});

describe("decisions committed together", () => {
  test(
    "passes a signed design approval and an accepted contract change in one commit under --base and --all",
    async () => {
      await onFeatureBranch();
      const id = await sdlcTask(repo);
      await finishSigned(repo, id, async () => {
        widenScope(id);
        await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);
      });
      await repo.commitAll(`finish ${id}`);

      const ranged = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const all = await verifyIn(repo, ["--all"]);

      expect(signaturesOf(recordOf(repo, id)).map((entry) => entry.kind)).toEqual(["stage", "contract", "stage"]);
      expect([ranged.exitCode, all.exitCode]).toEqual([0, 0]);
      expect(findingsOf(entryOf(ranged.report, id))).toEqual([]);
      expect(findingsOf(entryOf(all.report, id))).toEqual([]);
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "fails a contract that the agent weakened after every signed approval, committed with the whole task",
    async () => {
      await onFeatureBranch();
      const id = await sdlcTask(repo);
      await finishSigned(repo, id);
      weakenContract(id);
      repo.write(OUTSIDE_FILE, "# Changed outside the scope that the person approved\n");
      await repo.commitAll(`finish ${id}`);

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const problems = entryOf(verified.report, id).problems;

      expect(verified.exitCode).toBe(1);
      for (const stage of [DESIGN, REVIEW]) {
        expect(problems).toContain(`${stageDecision(id, stage)} ${MISMATCHED_CONTRACT}`);
        expect(problems).toContain(passedUnsigned(id, stage));
      }
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "fails a contract that the agent weakened after a signed contract acceptance, committed with the whole task",
    async () => {
      await onFeatureBranch();
      const id = await startedTask(repo, sourceTask({ pack: "spec-driven" }));
      await expectDecided(repo, ["approve", id]);
      await expectOk(repo, ["done"]);
      widenScope(id);
      await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);
      repo.write(DONE_FILE, "done\n");
      await expectOk(repo, ["done"]);
      weakenContract(id);
      repo.write(UNACCEPTED_FILE, "echo outside every scope that a person accepted\n");
      await repo.commitAll(`finish ${id}`);

      const ranged = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const all = await verifyIn(repo, ["--all"]);
      const mismatch = `${contractDecision(id)} ${MISMATCHED_CONTRACT}`;

      expect(recordOf(repo, id).status).toBe("done");
      expect([ranged.exitCode, all.exitCode]).toEqual([1, 1]);
      expect(entryOf(ranged.report, id).problems).toContain(mismatch);
      expect(entryOf(all.report, id).problems).toContain(mismatch);
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "stops ari done and fails --base when the agent weakens the contract between an acceptance and the next stage",
    async () => {
      await onFeatureBranch();
      const id = await sdlcTask(repo);
      await approveDesign(repo, id);
      await expectOk(repo, ["done"]);
      widenScope(id);
      await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);
      weakenContract(id);
      repo.write(DONE_FILE, "done\n");
      repo.write(UNACCEPTED_FILE, "echo outside every scope that a person accepted\n");

      const done = await ari(repo, ["done", "--json"]);
      await repo.commitAll(`implement ${id}`);
      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);

      expect(done.exitCode).toBe(1);
      expect(failure(done)._tag).toBe("DecisionUnsigned");
      expect(failure(done).message).toContain(`${contractDecision(id)} carries no valid signature`);
      expect(failure(done).message).toContain(`it ${MISMATCHED_CONTRACT}`);
      expect(verified.exitCode).toBe(1);
      expect(entryOf(verified.report, id).problems).toContain(`${contractDecision(id)} ${MISMATCHED_CONTRACT}`);
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "passes a contract change accepted before the start and changed again before it, under --base and --all",
    async () => {
      await onFeatureBranch();
      const id = await readySourceTask();
      widenScope(id);
      await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);
      setScope(id, SOURCE_SCOPE);
      await repo.commitAll(`narrow ${id} again`);
      await expectOk(repo, ["task", id, "--start"]);
      repo.write(DONE_FILE, "done\n");
      await expectOk(repo, ["done"]);
      await repo.commitAll(`finish ${id}`);

      const ranged = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const all = await verifyIn(repo, ["--all"]);

      expect(signaturesOf(recordOf(repo, id)).map((entry) => entry.kind)).toEqual(["contract"]);
      expect([ranged.exitCode, all.exitCode]).toEqual([0, 0]);
      expect(findingsOf(entryOf(ranged.report, id))).toEqual([]);
      expect(findingsOf(entryOf(all.report, id))).toEqual([]);
    },
    FLOW_TIMEOUT_MS,
  );

  test(
    "fails an approval whose contract the agent swapped before a person accepted a later change",
    async () => {
      await onFeatureBranch();
      const id = await sdlcTask(repo);
      await approveDesign(repo, id);
      await expectOk(repo, ["done"]);
      weakenContract(id);
      widenScope(id);
      await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);
      await repo.commitAll(`design ${id}`);

      const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);
      const problems = entryOf(verified.report, id).problems;

      expect(verified.exitCode).toBe(1);
      expect(problems).toContain(`${stageDecision(id, DESIGN)} ${MISMATCHED_CONTRACT}`);
      expect(problems).toContain(passedUnsigned(id, DESIGN));
    },
    FLOW_TIMEOUT_MS,
  );

  test("fails a forged approval committed in the same commit as the start", async () => {
    await onFeatureBranch();
    const id = await sdlcTask(repo);
    repo.write(designPath(id), LONG_DESIGN);
    const approval = await forgeApproval(repo, id);
    await repo.commitAll(`start ${id}`);

    const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);

    expect(verified.exitCode).toBe(1);
    expect(entryOf(verified.report, id).problems).toContain(noSignature(id, "stage", approval.at, DESIGN));
  });

  test("fails a whole done task committed in one commit with unsigned approvals", async () => {
    await onFeatureBranch();
    const id = await sdlcTask(repo);
    repo.write(DONE_FILE, "done\n");
    repo.write(designPath(id), LONG_DESIGN);
    const extras = approvedStages(DESIGN, REVIEW);
    forgeDone(repo.root, id, sdlcEvidence("test -f src/done.txt"), extras);
    await repo.commitAll(`finish ${id}`);

    const verified = await verifyIn(repo, ["--base", BASE_BRANCH]);
    const problems = entryOf(verified.report, id).problems;

    expect(verified.exitCode).toBe(1);
    expect(problems).toContain(passedUnsigned(id, DESIGN));
    expect(problems).toContain(passedUnsigned(id, REVIEW));
    for (const event of extras.events) {
      expect(problems).toContain(noSignature(id, "stage", event.at, event.stage ?? ""));
    }
  });
});
