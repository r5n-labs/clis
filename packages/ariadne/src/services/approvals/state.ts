import { hashContract } from "../../domain/contract";
import { stableStringify } from "../../domain/json";
import { availablePacks, gatesHash, resolvePack } from "../../domain/packs";
import { amend, approve, type FrozenHashes, resolve } from "../../domain/record";
import type { AriConfig, Pack, Stage, TaskRecord, TaskStatus } from "../../domain/types";
import { requireDoneChange } from "../done-amendment";
import { currentStage, reviewedState, scopedTestHashes } from "../gates";
import { fileHashes, mergeBase, resolveCommit } from "../repo";
import { listProjectPacks, readConfig, readTask, type StoredTask } from "../store";
import {
  FROZEN_CHANGES,
  type FrozenPart,
  type FrozenState,
  lastAsked,
  type PendingDecision,
  requireUnchanged,
} from "./displayed";

export type TaskState = { root: string; config: AriConfig; projectPacks: Pack[]; stored: StoredTask };
export type Expected = { decision: PendingDecision; frozen: FrozenState; record: TaskRecord };

export const OCCUPYING_STATUSES: ReadonlySet<TaskStatus> = new Set(["active", "blocked"]);

const DONE: TaskStatus = "done";
const UNFROZEN: FrozenHashes = { contractHash: "", gatesHash: null, lockHashes: {}, stageTestHashes: {} };
const FROZEN_ORDER: readonly FrozenPart[] = ["contract", "gates", "locks", "tests", "base", "artifacts", "tree"];

export function readTaskState(root: string, id: string): TaskState {
  const config = readConfig(root);
  return { config, projectPacks: listProjectPacks(root), root, stored: readTask(root, id, config) };
}

export function stageToDecide({ projectPacks, stored }: TaskState, kind: PendingDecision["kind"]): Stage | null {
  const { contract, record } = stored.task;
  if (kind !== "stage" || record.status !== "active") return null;
  return currentStage(stored.task, resolvePack(contract.pack, projectPacks));
}

export async function requireDecidable(
  { config, root, stored }: TaskState,
  decision: PendingDecision,
  stage: Stage | null,
  movedBase: string | null = null,
): Promise<void> {
  const { record } = stored.task;
  requireAcceptable(record, decision, stage, movedBase);
  if (decision.kind !== "contract" || record.status !== DONE || decision.onto !== undefined) return;
  await requireDoneChange(root, config, stored.task, stored.contractText);
}

export async function frozenState(
  state: TaskState,
  decision: PendingDecision,
  stage: Stage | null,
): Promise<FrozenState> {
  const { config, root, stored } = state;
  const { contract: written, record } = stored.task;
  const contract = hashContract(stored.contractText);
  switch (decision.kind) {
    case "answer":
      return { contract };
    case "stage": {
      if (stage === null) return { contract };
      const reviewed = await reviewedState(root, stage, decision.id);
      return { artifacts: stableStringify(reviewed.artifactHashes), contract, tree: reviewed.treeHash };
    }
    case "contract": {
      const started = OCCUPYING_STATUSES.has(record.status);
      const { onto } = decision;
      return {
        base: started && onto !== undefined ? await mergeBase(root, "HEAD", await resolveCommit(root, onto)) : null,
        contract,
        gates: currentGates(state),
        locks: stableStringify(await fileHashes(root, written.lock)),
        tests: started ? stableStringify(await scopedTestHashes(root, config, written)) : null,
      };
    }
  }
}

export function currentGates({ config, projectPacks, stored }: TaskState): string | null {
  const pack = availablePacks(projectPacks).find((candidate) => candidate.name === stored.task.contract.pack);
  return pack === undefined ? null : gatesHash(pack, config);
}

export async function requireSameState(
  root: string,
  { decision, frozen, record }: Expected,
  kept?: string,
): Promise<void> {
  const { id, kind } = decision;
  const present = readTaskState(root, id);
  requireSameBasis(record, present.stored.task.record, kept);
  requireUnchanged(id, frozenChange(frozen, await frozenState(present, decision, stageToDecide(present, kind))), kept);
}

export function requireSameBasis(shown: TaskRecord, present: TaskRecord, kept?: string): void {
  requireUnchanged(shown.id, basisChange(shown, present), kept);
}

function requireAcceptable(
  record: TaskRecord,
  decision: PendingDecision,
  stage: Stage | null,
  movedBase: string | null,
): void {
  const at = new Date().toISOString();
  switch (decision.kind) {
    case "stage":
      approve(record, { artifactHashes: {}, by: decision.by, stage: stage?.name ?? "", treeHash: "" }, at);
      return;
    case "answer":
      resolve(record, decision.answer, at);
      return;
    case "contract":
      amend(record, { ...UNFROZEN, base: movedBase, reason: decision.reason, stage: null }, at);
      return;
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
