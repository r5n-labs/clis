import type { Approval, DecisionKind, HistoryEvent, SignatureEntry, TaskRecord } from "../../domain/types";
import {
  DECISION_EVENTS,
  decisionKindOf,
  type InForce,
  inForceOf,
  type MatchOptions,
  matchProblems,
  payloadIndex,
  priorInForce,
  startIndex,
} from "./payload";
import type { SignatureCheck } from "./verify-signature";

export type BackingProblem =
  | { kind: "missing" }
  | { kind: "mismatch"; fields: string[] }
  | { kind: "invalid"; reason: string; signer: string };
export type Backing =
  | { entry: SignatureEntry; problem: null }
  | { entry: SignatureEntry | null; problem: BackingProblem };
export type Verifier = (entry: SignatureEntry) => Promise<SignatureCheck>;
export type DecisionAt = { index: number; kind: DecisionKind; event: HistoryEvent };
export type JudgedDecision = DecisionAt & { backing: Backing };
export type Judge = (decision: DecisionAt, inForce: InForce | null) => Promise<Backing>;

const MISSING: BackingProblem = { kind: "missing" };

export async function backingOf(
  record: TaskRecord,
  index: number,
  kind: DecisionKind,
  verify: Verifier,
  options: MatchOptions = {},
): Promise<Backing> {
  const candidates = (record.signatures ?? []).filter((entry) => entry.kind === kind && payloadIndex(entry) === index);
  let first: Backing | null = null;
  for (const entry of candidates) {
    const fields = matchProblems(entry, record, options);
    if (fields.length > 0) {
      first ??= { entry, problem: { fields, kind: "mismatch" } };
      continue;
    }
    const check = await verify(entry);
    if (check.ok) return { entry, problem: null };
    first ??= { entry, problem: { kind: "invalid", reason: check.reason, signer: entry.signer } };
  }
  return first ?? { entry: null, problem: MISSING };
}

export async function judgedDecisions(record: TaskRecord, judge: Judge): Promise<JudgedDecision[]> {
  const start = startIndex(record.history);
  const judged: JudgedDecision[] = [];
  let inForce: InForce | null = inForceOf(record);
  for (const [index, event] of [...record.history.entries()].reverse()) {
    if (index === start) inForce = null;
    const kind = decisionKindOf(event.type);
    if (kind === null) continue;
    const backing = await judge({ event, index, kind }, inForce);
    judged.push({ backing, event, index, kind });
    if (kind === "contract") inForce = backing.problem === null ? priorInForce(backing.entry) : null;
  }
  return judged.reverse();
}

export function backingReason(problem: BackingProblem): string {
  switch (problem.kind) {
    case "missing":
      return "no signatures entry backs it";
    case "mismatch":
      return `it does not match the signed payload: ${problem.fields.join(", ")}`;
    case "invalid":
      return problem.reason;
  }
}

export function approvalIndex(record: TaskRecord, approval: Approval): number {
  return record.history.findIndex(
    (event) =>
      event.type === DECISION_EVENTS.stage &&
      event.stage === approval.stage &&
      event.at === approval.at &&
      event.by === approval.by,
  );
}

export function lastAmendedBefore(history: readonly HistoryEvent[], end: number): number {
  return history.slice(0, end).findLastIndex((event) => event.type === DECISION_EVENTS.contract);
}
