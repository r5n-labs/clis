import type { TaskRecord } from "../../domain/types";
import type { DecisionSigner } from "../decisions/recording";
import { snapshotAutomatically } from "../snapshots/save";
import { amendTask, approveStage, resolveTask } from "../workflow";
import type { PendingDecision } from "./displayed";

export type RecordedStage = {
  kind: "stage";
  by: string;
  record: TaskRecord;
  snapshot: string | null;
  stage: string | null;
  warning: string | null;
};
export type RecordedAnswer = { kind: "answer"; knowledgeId: string | null; record: TaskRecord };
export type RecordedContract = { kind: "contract"; reason: string; record: TaskRecord };
export type RecordedTask = RecordedStage | RecordedAnswer | RecordedContract;

class Rehearsed extends Error {
  readonly _tag = "Rehearsed";
}

const STOPPING_SIGNER: DecisionSigner = {
  sign: async () => {
    throw new Rehearsed("the rehearsal stops where the decision would be signed");
  },
  summary: "",
};

export async function recordDecision(
  root: string,
  decision: PendingDecision,
  signer: DecisionSigner | null,
): Promise<RecordedTask> {
  switch (decision.kind) {
    case "stage": {
      const { by, id, kind } = decision;
      const { record } = await approveStage(root, id, by, { signer });
      const saved = await snapshotAutomatically(root, id, "approve");
      const stage = record.approvals.at(-1)?.stage ?? null;
      return { by, kind, record, snapshot: saved.id, stage, warning: saved.warning };
    }
    case "answer": {
      const { knowledgeId, task } = await resolveTask(root, decision.id, decision.answer, { signer });
      return { kind: decision.kind, knowledgeId, record: task.record };
    }
    case "contract": {
      const { id, kind, onto, reason } = decision;
      const { record } = await amendTask(root, id, reason, { onto, signer });
      return { kind, reason, record };
    }
  }
}

export async function rehearseDecision(root: string, decision: PendingDecision): Promise<void> {
  try {
    await recordDecision(root, decision, STOPPING_SIGNER);
  } catch (error) {
    if (error instanceof Rehearsed) return;
    throw error;
  }
  throw new Error(`The rehearsal of a decision about task "${decision.id}" was not stopped before it was recorded`);
}
