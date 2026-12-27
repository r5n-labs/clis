import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import type { TrustStatus } from "../trust/status";
import type { FrozenState, PendingDecision } from "./displayed";
import type { Candidate, InboxKind } from "./items";
import type { ProposalAuthor } from "./proposal-schema";
import { frozenState, readTaskState, requireDecidable, stageToDecide, type TaskState } from "./state";

export type TaskChoice = {
  subject: "task";
  code: string | null;
  decision: PendingDecision;
  frozen: FrozenState;
  stage: string | null;
  state: TaskState;
  author: ProposalAuthor | null;
  afterContract: boolean;
};
export type TrustChoice = { subject: "trust"; code: string | null; status: TrustStatus; worktrees: string[] };
export type Choice = TaskChoice | TrustChoice;

const RECORDING_ORDER: Record<InboxKind, number> = { answer: 2, config: 0, contract: 1, stage: 3 };
const LIST_HINT = "Run 'ari approve' to see what waits for a person now, with the present codes";

export async function choiceOf(root: string, decision: PendingDecision): Promise<TaskChoice> {
  const state = readTaskState(root, decision.id);
  const stage = stageToDecide(state, decision.kind);
  await requireDecidable(state, decision, stage);
  const frozen = await frozenState(state, decision, stage);
  return {
    afterContract: false,
    author: null,
    code: null,
    decision,
    frozen,
    stage: stage?.name ?? null,
    state,
    subject: "task",
  };
}

export function chosen(candidate: Candidate, typed: string | null = null): Choice {
  const { code, stage } = candidate.item;
  if (candidate.subject === "trust") {
    return { code, status: candidate.status, subject: "trust", worktrees: candidate.worktrees };
  }
  const { afterContract, decision, frozen, held, proposal } = candidate;
  return {
    afterContract,
    author: proposal?.author ?? null,
    code,
    decision: typed === null ? decision : withText(decision, typed),
    frozen,
    stage: decision.kind === "stage" ? stage : null,
    state: held,
    subject: "task",
  };
}

export function inRecordingOrder(choices: readonly Choice[]): Choice[] {
  return choices.toSorted(
    (left, right) =>
      RECORDING_ORDER[kindOf(left)] - RECORDING_ORDER[kindOf(right)] ||
      compareStrings(subjectOf(left), subjectOf(right)),
  );
}

export function kindOf(choice: Choice): InboxKind {
  return choice.subject === "trust" ? "config" : choice.decision.kind;
}

export function rootOf(choice: Choice): string {
  return choice.subject === "trust" ? choice.status.root : choice.state.root;
}

export function followsContract(choice: Choice, choices: readonly Choice[]): boolean {
  if (choice.subject === "trust" || !choice.afterContract) return false;
  return choices.some((other) => other.subject === "task" && isContractOf(other, choice));
}

export function requireContracts(choices: readonly Choice[]): void {
  const early = choices.find(
    (choice) => choice.subject === "task" && choice.afterContract && !followsContract(choice, choices),
  );
  if (early?.subject !== "task") return;
  throw refusal(
    "ApproveContractFirst",
    `The contract of task "${early.decision.id}" changed, so its stage can be approved only together with that contract, and nothing was recorded`,
    "Pick the changed contract as well, or accept it first",
  );
}

export function candidatesWith(candidates: readonly Candidate[], codes: readonly string[]): Candidate[] {
  const found = codes.map((code) => ({ code, matching: candidates.filter(({ item }) => item.code === code) }));
  const unknown = found.filter(({ matching }) => matching.length === 0).map(({ code }) => code);
  if (unknown.length > 0) {
    throw refusal(
      "ApproveCodeUnknown",
      `No decision that waits has the code ${unknown.join(" or ")}: it was recorded, or something that it stands for changed, so nothing was recorded`,
    );
  }
  const shared = found.find(({ matching }) => matching.length > 1);
  if (shared !== undefined) {
    throw refusal(
      "ApproveCodeAmbiguous",
      `${shared.matching.length} decisions have the code ${shared.code}, so nothing was recorded`,
      "Decide them one by one with 'ari approve <id>', or let an agent propose one of them again",
    );
  }
  return found.flatMap(({ matching }) => matching);
}

export function requireComplete(candidates: readonly Candidate[]): void {
  const incomplete = candidates.find(({ item }) => item.needs !== null)?.item;
  if (incomplete === undefined) return;
  throw refusal(
    "ApproveItemIncomplete",
    `The decision ${incomplete.code} about task "${incomplete.task}" still needs ${incomplete.needs === "answer" ? "an answer" : "a reason"}, so nothing was recorded`,
    "Run 'ari approve' at a terminal, which asks for it, or let an agent file it with 'ari propose'",
  );
}

function isContractOf(contract: TaskChoice, { decision, state }: TaskChoice): boolean {
  const { id, kind } = contract.decision;
  return kind === "contract" && id === decision.id && contract.state.root === state.root;
}

function withText(decision: PendingDecision, text: string): PendingDecision {
  switch (decision.kind) {
    case "stage":
      return decision;
    case "answer":
      return { ...decision, answer: text };
    case "contract":
      return { ...decision, reason: text };
  }
}

function subjectOf(choice: Choice): string {
  return choice.subject === "trust" ? choice.status.root : choice.decision.id;
}

function refusal(tag: string, message: string, hint: string = LIST_HINT): Exit {
  return new Exit(message, hint, FAILURE_EXIT_CODE, { tag });
}
