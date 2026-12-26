import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import type { TaskRecord } from "../../domain/types";
import type { Decision, DecisionSigner } from "../decisions/recording";
import { NOTHING_RECORDED } from "../presence/types";

export type PendingDecision =
  | { kind: "stage"; id: string; by: string }
  | { kind: "answer"; id: string; answer: string }
  | { kind: "contract"; id: string; reason: string; onto: string | undefined };
export type FrozenPart = "contract" | "gates" | "locks" | "tests" | "base" | "artifacts" | "tree";
export type FrozenState = Partial<Record<FrozenPart, string | null>>;
export type ShownDecision = {
  decision: PendingDecision;
  record: TaskRecord;
  stage: string | null;
  frozen: FrozenState;
};

type Comparison = readonly [shown: string | null | undefined, signed: string | null, change: string];

export const FROZEN_CHANGES: Record<FrozenPart, string> = {
  artifacts: "an artifact of its stage changed",
  base: "the commit its base would move to changed",
  contract: "its contract changed",
  gates: "its gates changed",
  locks: "a locked file changed",
  tests: "a test file in its scope changed",
  tree: "the working tree changed",
};

const DONE = "done";
const OTHER_STAGE = "it is now at another stage";
const OTHER_QUESTION = "it was asked another question";
const OTHER_APPROVER = "the approver changed";
const OTHER_ANSWER = "the answer changed";
const OTHER_BASE = "its base changed";
const OTHER_KIND = "another kind of decision was about to be signed";
const NOTHING_SIGNED = "nothing was signed or recorded";

export function displayedSigner(
  signer: DecisionSigner,
  shown: ShownDecision,
  kept: string = NOTHING_SIGNED,
): DecisionSigner {
  return {
    sign: async (decision) => {
      requireUnchanged(shown.decision.id, displayedChange(shown, decision), kept, "after it was shown");
      return signer.sign(decision);
    },
    summary: signer.summary,
  };
}

function displayedChange(shown: ShownDecision, decision: Decision): string | null {
  if (decision.kind !== shown.decision.kind) return OTHER_KIND;
  return firstChange([...recordComparisons(shown.record, decision.prior), ...comparisons(shown, decision)]);
}

export function requireUnchanged(
  id: string,
  change: string | null,
  kept: string = NOTHING_RECORDED,
  when = "while the confirmation waited",
): void {
  if (change === null) return;
  throw new Exit(
    `Task "${id}" changed ${when} (${change}), so ${kept}`,
    `Look at the task with 'ari task ${id}', then run the command again`,
    FAILURE_EXIT_CODE,
    { tag: "ApproveTaskChanged" },
  );
}

export function lastAsked(record: TaskRecord): string | null {
  return record.history.findLast((event) => event.type === "blocked")?.at ?? null;
}

function recordComparisons(shown: TaskRecord, signed: TaskRecord): Comparison[] {
  return [
    [shown.contractHash, signed.contractHash, FROZEN_CHANGES.contract],
    [shown.gatesHash, signed.gatesHash, FROZEN_CHANGES.gates],
    [shown.base, signed.base, OTHER_BASE],
  ];
}

function comparisons(shown: ShownDecision, { applied, prior }: Decision): Comparison[] {
  const { decision, frozen, record } = shown;
  switch (decision.kind) {
    case "stage": {
      const approval = applied.approvals.at(-1);
      return [
        [shown.stage, approval?.stage ?? null, OTHER_STAGE],
        [decision.by, approval?.by ?? null, OTHER_APPROVER],
        [frozen.tree, approval?.treeHash ?? null, FROZEN_CHANGES.tree],
        [
          frozen.artifacts,
          approval === undefined ? null : stableStringify(approval.artifactHashes),
          FROZEN_CHANGES.artifacts,
        ],
      ];
    }
    case "answer":
      return [
        [lastAsked(record), lastAsked(prior), OTHER_QUESTION],
        [record.question, prior.question, OTHER_QUESTION],
        [decision.answer.trim(), applied.history.at(-1)?.detail ?? null, OTHER_ANSWER],
      ];
    case "contract": {
      const done = record.status === DONE;
      const gates = done ? record.gatesHash : (frozen.gates ?? null);
      const locks = done ? stableStringify(record.lockHashes) : frozen.locks;
      return [
        [frozen.contract, applied.contractHash, FROZEN_CHANGES.contract],
        [gates, applied.gatesHash, FROZEN_CHANGES.gates],
        [locks, stableStringify(applied.lockHashes), FROZEN_CHANGES.locks],
        [frozen.tests, frozen.tests === null ? null : stableStringify(applied.stageTestHashes), FROZEN_CHANGES.tests],
        [frozen.base, frozen.base === null ? null : applied.base, FROZEN_CHANGES.base],
      ];
    }
  }
}

function firstChange(checks: readonly Comparison[]): string | null {
  return checks.find(([shown, signed]) => shown !== signed)?.[2] ?? null;
}
