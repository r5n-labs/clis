import { hashContract } from "../domain/contract";
import { sha256Hex } from "../domain/hash";
import { stableLine, stableStringify } from "../domain/json";
import { availablePacks, gatesHash, resolvePack } from "../domain/packs";
import { amend, approve, type FrozenHashes, resolve } from "../domain/record";
import type { AriConfig, Stage, TaskRecord } from "../domain/types";
import {
  displayedSigner,
  FROZEN_CHANGES,
  type FrozenPart,
  type FrozenState,
  lastAsked,
  type PendingDecision,
  requireUnchanged,
  type ShownDecision,
} from "../services/approvals/displayed";
import { presenceSigner } from "../services/approvals/presence-signer";
import type { DecisionSigner } from "../services/decisions/recording";
import { currentStage, reviewedState, scopedTestHashes } from "../services/gates";
import { confirmPresence } from "../services/presence/confirm";
import { resolvePresence } from "../services/presence/method";
import { NOTHING_RECORDED } from "../services/presence/types";
import { fileHashes, mergeBase, resolveCommit } from "../services/repo";
import { listProjectPacks, readConfig, readTask, type StoredTask } from "../services/store";
import { type DecisionScreen, type ScreenRow, screenText } from "./approve-screen";

export type DecisionPlace = { here: string; root: string };

type DecisionTask = StoredTask & { config: AriConfig; stage: Stage | null };

const TRUST_KEPT = "the trust record was kept";
const UNFROZEN: FrozenHashes = { contractHash: "", gatesHash: null, lockHashes: {}, stageTestHashes: {} };
const FROZEN_ORDER: readonly FrozenPart[] = ["contract", "gates", "locks", "tests", "base", "artifacts", "tree"];

export async function confirmTaskDecision(
  { here, root }: DecisionPlace,
  decision: PendingDecision,
  prepareSigner: () => Promise<DecisionSigner | null>,
): Promise<DecisionSigner | null> {
  const before = readDecisionTask(root, decision);
  requireAcceptable(decision, before);
  const signer = await prepareSigner();
  const choice = await resolvePresence(root);
  const frozen = await frozenState(root, decision, before);
  const shown: ShownDecision = { decision, frozen, record: before.task.record, stage: before.stage?.name ?? null };
  const screen = decisionScreen(decision, before, [
    ...(root === here ? [] : [{ label: "Worktree", text: root }]),
    ...(signer === null ? [] : [{ label: "Signature", text: signer.summary }]),
  ]);
  if (signer !== null && choice.method === "key") {
    process.stderr.write(screenText(screen, "signature"));
    return displayedSigner(presenceSigner(signer, choice.requireVerified), shown);
  }
  await confirmPresence(choice, {
    digest: decisionDigest(root, shown),
    kept: NOTHING_RECORDED,
    reason: decisionReason(shown),
    screen: screenText(screen, choice.method),
  });
  const after = readDecisionTask(root, decision);
  requireUnchanged(decision.id, basisChange(before.task.record, after.task.record));
  requireUnchanged(decision.id, frozenChange(frozen, await frozenState(root, decision, after)));
  return signer === null ? null : displayedSigner(signer, shown);
}

export async function confirmRevoke(root: string): Promise<void> {
  const choice = await resolvePresence(root);
  const screen: DecisionScreen = {
    heading: "Forget a trust record",
    question: "Forget this trust record?",
    rows: [{ label: "Repository", text: root }],
    task: null,
  };
  await confirmPresence(choice, {
    digest: sha256Hex(stableLine({ revoke: root })),
    kept: TRUST_KEPT,
    reason: `forget ari's trust record of ${root}`,
    screen: screenText(screen, choice.method),
  });
}

function readDecisionTask(root: string, decision: PendingDecision): DecisionTask {
  const config = readConfig(root);
  const stored = readTask(root, decision.id, config);
  const { contract, record } = stored.task;
  const approving = decision.kind === "stage" && record.status === "active";
  const stage = approving ? currentStage(stored.task, resolvePack(contract.pack, listProjectPacks(root))) : null;
  return { ...stored, config, stage };
}

function requireAcceptable(decision: PendingDecision, { stage, task }: DecisionTask): void {
  const at = new Date().toISOString();
  const { record } = task;
  switch (decision.kind) {
    case "stage":
      approve(record, { artifactHashes: {}, by: decision.by, stage: stage?.name ?? "", treeHash: "" }, at);
      return;
    case "answer":
      resolve(record, decision.answer, at);
      return;
    case "contract":
      amend(record, { ...UNFROZEN, base: null, reason: decision.reason, stage: null }, at);
      return;
  }
}

async function frozenState(root: string, decision: PendingDecision, read: DecisionTask): Promise<FrozenState> {
  const contract = hashContract(read.contractText);
  switch (decision.kind) {
    case "answer":
      return { contract };
    case "stage": {
      if (read.stage === null) return { contract };
      const reviewed = await reviewedState(root, read.stage, decision.id);
      return { artifacts: stableStringify(reviewed.artifactHashes), contract, tree: reviewed.treeHash };
    }
    case "contract":
      return { ...(await amendedState(root, decision.onto, read)), contract };
  }
}

async function amendedState(root: string, onto: string | undefined, read: DecisionTask): Promise<FrozenState> {
  const { config, task } = read;
  const { contract, record } = task;
  const started = record.status === "active" || record.status === "blocked";
  const pack = availablePacks(listProjectPacks(root)).find((candidate) => candidate.name === contract.pack);
  const moved = started && onto !== undefined;
  return {
    base: moved ? await mergeBase(root, "HEAD", await resolveCommit(root, onto)) : null,
    gates: pack === undefined ? null : gatesHash(pack, config),
    locks: stableStringify(await fileHashes(root, contract.lock)),
    tests: started ? stableStringify(await scopedTestHashes(root, config, contract)) : null,
  };
}

function decisionScreen(
  decision: PendingDecision,
  { stage, task }: DecisionTask,
  further: readonly ScreenRow[],
): DecisionScreen {
  const subject = { id: decision.id, title: task.contract.title };
  switch (decision.kind) {
    case "stage":
      return {
        heading: `Approve the ${stage?.name ?? ""} stage`,
        question: "Approve this stage?",
        rows: [{ label: "Approver", text: decision.by }, ...further],
        task: subject,
      };
    case "answer":
      return {
        heading: "Answer a blocked task",
        question: "Record this answer?",
        rows: [
          { label: "Question", text: task.record.question ?? "" },
          { label: "Answer", text: decision.answer },
          ...further,
        ],
        task: subject,
      };
    case "contract":
      return {
        heading: "Accept a changed contract",
        question: "Accept this contract?",
        rows: [
          { label: "Reason", text: decision.reason },
          ...(decision.onto === undefined
            ? []
            : [{ label: "Base", text: `moves to the merge base of HEAD and ${decision.onto}` }]),
          ...further,
        ],
        task: subject,
      };
  }
}

function decisionDigest(root: string, { decision, frozen, record }: ShownDecision): string {
  const { question, stage, status } = record;
  return sha256Hex(stableLine({ asked: lastAsked(record), decision, frozen, question, root, stage, status }));
}

function decisionReason({ decision, stage }: ShownDecision): string {
  switch (decision.kind) {
    case "stage":
      return `approve the ${stage ?? ""} stage of ari task "${decision.id}"`;
    case "answer":
      return `answer the question of ari task "${decision.id}"`;
    case "contract":
      return `accept the changed contract of ari task "${decision.id}"`;
  }
}

function basisChange(before: TaskRecord, after: TaskRecord): string | null {
  if (before.status !== after.status) return `its status is now ${after.status}`;
  if (before.stage !== after.stage) return "it is now at another stage";
  if (before.question !== after.question || lastAsked(before) !== lastAsked(after)) {
    return "it was asked another question";
  }
  return null;
}

function frozenChange(before: FrozenState, after: FrozenState): string | null {
  const part = FROZEN_ORDER.find((name) => before[name] !== after[name]);
  return part === undefined ? null : FROZEN_CHANGES[part];
}
