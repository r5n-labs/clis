import { describe, expect, test } from "bun:test";
import { Exit } from "@r5n/cli-core";
import { stableStringify } from "../../src/domain/json";
import type { TaskRecord } from "../../src/domain/types";
import {
  displayedSigner,
  type FrozenState,
  type PendingDecision,
  type ShownDecision,
} from "../../src/services/approvals/displayed";
import type { Decision, DecisionSigner } from "../../src/services/decisions/recording";
import { readRecord } from "../../src/services/store";
import { amendTask, approveStage, resolveTask } from "../../src/services/workflow";
import { expectOk } from "../helpers/cli";
import { perTestRepo, seededRepo } from "../helpers/git-repo";
import { editConfig, featureContract, featureDesign, featureTask } from "../helpers/run";
import { expectDecided, FLOW_TIMEOUT_MS, signaturesOf, signingRepo } from "../helpers/signing";
import { contractText } from "../helpers/tasks";
import { finishedTask, sourceTask } from "../helpers/verify";

type Signing = { signer: DecisionSigner };
type Capturing = { signer: DecisionSigner; signed: Decision[] };

const APPROVER = "Ari Tester";
const REASON = "Widen the scope to the docs";
const NOT_SIGNED = "the test signer stops here";
const CHANGED = "ApproveTaskChanged";
const OTHER_HASH = "0".repeat(64);
const RECORD_CHANGES: [field: string, change: Partial<TaskRecord>, reported: string][] = [
  ["contract hash", { contractHash: OTHER_HASH }, "(its contract changed)"],
  ["gates hash", { gatesHash: OTHER_HASH }, "(its gates changed)"],
  ["base", { base: OTHER_HASH }, "(its base changed)"],
];

const repo = perTestRepo(() => seededRepo({ "README.md": "# fixture\n" }));

function capturing(): Capturing {
  const signed: Decision[] = [];
  return {
    signed,
    signer: {
      sign: async (decision) => {
        signed.push(decision);
        throw new Error(NOT_SIGNED);
      },
      summary: "",
    },
  };
}

async function stopped(run: Promise<unknown>): Promise<Error> {
  try {
    await run;
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
  throw new Error("expected the recording to stop");
}

async function decisionOf(record: (options: Signing) => Promise<unknown>): Promise<Decision> {
  const inner = capturing();
  expect((await stopped(record({ signer: inner.signer }))).message).toBe(NOT_SIGNED);
  const [decision] = inner.signed;
  if (decision === undefined) throw new Error("the service signed nothing");
  return decision;
}

function frozenOf(decision: PendingDecision, { applied }: Decision): FrozenState {
  switch (decision.kind) {
    case "stage": {
      const approval = applied.approvals.at(-1);
      return { artifacts: stableStringify(approval?.artifactHashes ?? {}), tree: approval?.treeHash ?? null };
    }
    case "answer":
      return {};
    case "contract":
      return {
        base: null,
        contract: applied.contractHash,
        gates: applied.gatesHash,
        locks: stableStringify(applied.lockHashes),
        tests: stableStringify(applied.stageTestHashes),
      };
  }
}

async function shownFor(
  decision: PendingDecision,
  record: (options: Signing) => Promise<unknown>,
): Promise<ShownDecision> {
  const read: TaskRecord = readRecord(repo.root, decision.id);
  const captured = await decisionOf(record);
  const stage = decision.kind === "stage" ? (captured.applied.approvals.at(-1)?.stage ?? null) : null;
  return { decision, frozen: frozenOf(decision, captured), record: read, stage };
}

async function guardedRefusal(shown: ShownDecision, record: (options: Signing) => Promise<unknown>): Promise<string> {
  const inner = capturing();
  const error = await stopped(record({ signer: displayedSigner(inner.signer, shown) }));
  expect(inner.signed).toEqual([]);
  if (!(error instanceof Exit) || error._tag !== CHANGED) throw error;
  return error.message;
}

describe("the displayed-state guard", () => {
  test("passes an unchanged stage approval on to the signer", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    repo.write(`.ari/designs/${id}.md`, featureDesign());
    const record = (options: Signing) => approveStage(repo.root, id, APPROVER, options);
    const shown = await shownFor({ by: APPROVER, id, kind: "stage" }, record);

    const inner = capturing();
    const error = await stopped(record({ signer: displayedSigner(inner.signer, shown) }));

    expect(error.message).toBe(NOT_SIGNED);
    expect(inner.signed).toHaveLength(1);
  });

  test("refuses a stage approval whose tree changed after it was shown, before anything is signed", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    repo.write(`.ari/designs/${id}.md`, featureDesign());
    const record = (options: Signing) => approveStage(repo.root, id, APPROVER, options);
    const shown = await shownFor({ by: APPROVER, id, kind: "stage" }, record);

    repo.write("src/late.txt", "late\n");

    expect(await guardedRefusal(shown, record)).toBe(
      `Task "${id}" changed after it was shown (the working tree changed), so nothing was signed or recorded`,
    );
    expect(readRecord(repo.root, id).approvals).toEqual([]);
  });

  test("refuses a stage approval by another approver than the one shown", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    repo.write(`.ari/designs/${id}.md`, featureDesign());
    const shown = await shownFor({ by: APPROVER, id, kind: "stage" }, (options) =>
      approveStage(repo.root, id, APPROVER, options),
    );

    const message = await guardedRefusal(shown, (options) => approveStage(repo.root, id, "Someone Else", options));

    expect(message).toContain("(the approver changed)");
  });

  test.each(RECORD_CHANGES)(
    "refuses a stage approval whose recorded %s is not the one shown",
    async (_f, change, reported) => {
      const id = await featureTask(repo, featureContract(), { start: true });
      repo.write(`.ari/designs/${id}.md`, featureDesign());
      const record = (options: Signing) => approveStage(repo.root, id, APPROVER, options);
      const shown = await shownFor({ by: APPROVER, id, kind: "stage" }, record);

      expect(await guardedRefusal({ ...shown, record: { ...shown.record, ...change } }, record)).toContain(reported);
    },
  );

  test.each(RECORD_CHANGES)(
    "refuses an answer when the recorded %s is not the one shown",
    async (_f, change, reported) => {
      const id = await featureTask(repo, featureContract(), { start: true });
      await expectOk(repo, ["task", id, "--block", "First question?"]);
      const record = (options: Signing) => resolveTask(repo.root, id, "Yes", options);
      const shown = await shownFor({ answer: "Yes", id, kind: "answer" }, record);

      expect(await guardedRefusal({ ...shown, record: { ...shown.record, ...change } }, record)).toContain(reported);
    },
  );

  test("refuses a stage approval after another process widened the contract and its record", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    repo.write(`.ari/designs/${id}.md`, featureDesign());
    const record = (options: Signing) => approveStage(repo.root, id, APPROVER, options);
    const shown = await shownFor({ by: APPROVER, id, kind: "stage" }, record);

    const contract = `.ari/tasks/${id}.md`;
    repo.write(contract, repo.read(contract).replace('"src/**"', '"src/**","docs/**"'));
    await expectOk(repo, ["approve", id, "--contract", "--reason", REASON]);

    expect(await guardedRefusal(shown, record)).toContain("(its contract changed)");
    expect(readRecord(repo.root, id).approvals).toEqual([]);
  });

  test("refuses a stage approval of another stage or with another artifact than the one shown", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    repo.write(`.ari/designs/${id}.md`, featureDesign());
    const record = (options: Signing) => approveStage(repo.root, id, APPROVER, options);
    const shown = await shownFor({ by: APPROVER, id, kind: "stage" }, record);

    expect(await guardedRefusal({ ...shown, stage: "review" }, record)).toContain("(it is now at another stage)");
    expect(await guardedRefusal({ ...shown, frozen: { ...shown.frozen, artifacts: "{}" } }, record)).toContain(
      "(an artifact of its stage changed)",
    );
  });

  test("refuses an answer to a question asked again after it was shown, and an answer that differs", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    await expectOk(repo, ["task", id, "--block", "First question?"]);
    const decision: PendingDecision = { answer: "Yes", id, kind: "answer" };
    const shown = await shownFor(decision, (options) => resolveTask(repo.root, id, "Yes", options));

    expect(await guardedRefusal(shown, (options) => resolveTask(repo.root, id, "No", options))).toContain(
      "(the answer changed)",
    );

    await expectOk(repo, ["approve", id, "--answer", "Another answer"]);
    await expectOk(repo, ["task", id, "--block", "Second question?"]);

    expect(await guardedRefusal(shown, (options) => resolveTask(repo.root, id, "Yes", options))).toContain(
      "(it was asked another question)",
    );
    expect(readRecord(repo.root, id).status).toBe("blocked");
  });

  test("refuses an accepted contract that was widened again after it was shown", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    const contract = `.ari/tasks/${id}.md`;
    repo.write(contract, repo.read(contract).replace('"src/**"', '"src/**","docs/**"'));
    const record = (options: Signing) => amendTask(repo.root, id, REASON, options);
    const shown = await shownFor({ id, kind: "contract", onto: undefined, reason: REASON }, record);

    repo.write(contract, repo.read(contract).replace('"docs/**"', '"docs/**","lib/**"'));

    expect(await guardedRefusal(shown, record)).toContain("(its contract changed)");
  });

  test("refuses an accepted contract whose gates were unknown when it was shown but are known when it is signed", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    const contract = `.ari/tasks/${id}.md`;
    repo.write(contract, repo.read(contract).replace('"src/**"', '"src/**","docs/**"'));
    const record = (options: Signing) => amendTask(repo.root, id, REASON, options);
    const shown = await shownFor({ id, kind: "contract", onto: undefined, reason: REASON }, record);

    expect(await guardedRefusal({ ...shown, frozen: { ...shown.frozen, gates: null } }, record)).toContain(
      "(its gates changed)",
    );
  });

  test("refuses an accepted contract whose scoped test changed or whose base moved after it was shown", async () => {
    const id = await featureTask(repo, featureContract(), { start: true });
    const contract = `.ari/tasks/${id}.md`;
    repo.write(contract, repo.read(contract).replace('"src/**"', '"src/**","docs/**"'));
    const record = (options: Signing) => amendTask(repo.root, id, REASON, options);
    const shown = await shownFor({ id, kind: "contract", onto: undefined, reason: REASON }, record);

    expect(await guardedRefusal({ ...shown, frozen: { ...shown.frozen, base: OTHER_HASH } }, record)).toContain(
      "(the commit its base would move to changed)",
    );

    repo.write("src/late.test.ts", "late\n");

    expect(await guardedRefusal(shown, record)).toContain("(a test file in its scope changed)");
  });

  test("refuses an accepted contract whose locked file changed after it was shown", async () => {
    const id = await featureTask(repo, featureContract({ lock: ["README.md"] }), { start: true });
    const contract = `.ari/tasks/${id}.md`;
    repo.write(contract, repo.read(contract).replace('"src/**"', '"src/**","docs/**"'));
    const record = (options: Signing) => amendTask(repo.root, id, REASON, options);
    const shown = await shownFor({ id, kind: "contract", onto: undefined, reason: REASON }, record);

    repo.write("README.md", "# changed\n");

    expect(await guardedRefusal(shown, record)).toContain("(a locked file changed)");
  });

  test(
    "still signs an accepted change of a done task whose gates and locked file changed since it finished",
    async () => {
      await signingRepo(repo);
      await repo.commitAll("require signed decisions");
      const contract = sourceTask({ lock: ["README.md"] });
      const { id } = await finishedTask(repo, contract);
      const finished = readRecord(repo.root, id);
      editConfig(repo, (config) => {
        config.testGlobs = ["**/*.check.ts"];
      });
      repo.write("README.md", "# changed later\n");
      repo.write(`.ari/tasks/${id}.md`, contractText({ ...contract, checks: { works: { run: "true" } } }));

      await expectDecided(repo, ["approve", id, "--contract", "--reason", REASON]);

      const accepted = readRecord(repo.root, id);
      expect(signaturesOf(accepted)).toHaveLength(1);
      expect(accepted.contractHash).not.toBe(finished.contractHash);
      expect(accepted).toMatchObject({
        gatesHash: finished.gatesHash,
        lockHashes: finished.lockHashes,
        status: "done",
      });
    },
    FLOW_TIMEOUT_MS,
  );
});
