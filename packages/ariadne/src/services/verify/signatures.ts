import { stableLine } from "../../domain/json";
import type { Approval, HistoryEvent, TaskRecord } from "../../domain/types";
import { ALLOWED_SIGNERS_PATH } from "../ari-paths";
import { listsPrincipal, signersAt } from "../decisions/allowed-signers";
import {
  approvalIndex,
  type BackingProblem,
  backingOf,
  type DecisionAt,
  type JudgedDecision,
  judgedDecisions,
  lastAmendedBefore,
  type Verifier,
} from "../decisions/backing";
import { DECISION_EVENTS, payloadIndex } from "../decisions/payload";
import { requiresSigning } from "../decisions/policy";
import { verifySignature } from "../decisions/verify-signature";
import type { TaskHistory } from "./authority";
import { type AttestedGate, type Findings, hasRange, type VerifyWindow } from "./context";
import type { CoverageLabel } from "./coverage";
import { sameIncarnation, shortCommit } from "./record-history";
import { refConfig } from "./ref-config";
import { isOccupying } from "./selection";

export type SigningSource = { required: boolean; label: string; signers: string | null; timed: boolean };
export type DecisionReview = {
  approvalReason: (approval: Approval) => string;
  personGate: (stage: string, at: string) => void;
  findings: () => Findings;
};

type Judgement = JudgedDecision & { fresh: boolean };
type Review = {
  source: SigningSource;
  record: TaskRecord;
  baseline: TaskRecord | null;
  judgements: Map<number, Judgement>;
  currentStage: string;
};

const HEAD_LABEL = "HEAD";
const UNLISTED = "the signer is not listed";
const NOT_SIGNED = "the approval is not signed";
const NO_LONGER_LISTED = `whom ${ALLOWED_SIGNERS_PATH} at HEAD no longer lists`;
const FINISH_EVENTS: ReadonlySet<string> = new Set(["advanced", "done"]);
const NOT_FOUND = -1;

const UNSIGNED_REVIEW: DecisionReview = {
  approvalReason: ({ at, by }) => `approved by ${by} at ${at}; ${NOT_SIGNED}`,
  findings: () => ({ attested: [], problems: [] }),
  personGate: () => undefined,
};

export async function signingSource(root: string, window: VerifyWindow, label: CoverageLabel): Promise<SigningSource> {
  if (!hasRange(window)) {
    return { label: HEAD_LABEL, required: false, signers: await signersAt(root, window.head), timed: true };
  }
  const where = label.ref ?? shortCommit(window.fork);
  const config = await refConfig(root, window.target, { command: label.command, label: where });
  const signers = await signersAt(root, window.target);
  return { label: where, required: requiresSigning(config), signers, timed: false };
}

export async function decisionReview(
  source: SigningSource,
  history: TaskHistory,
  record: TaskRecord,
  currentStage: string,
): Promise<DecisionReview> {
  if (!source.required && (record.signatures ?? []).length === 0) return UNSIGNED_REVIEW;
  const fork = history.forkRecord;
  const held = fork !== null && sameIncarnation(fork, record) && isOccupying(fork.status);
  const baseline = held ? fork : null;
  const review: Review = { baseline, currentStage, judgements: await judged(source, record, baseline), record, source };
  const problems = new Set(source.timed ? timedProblems(review) : requiredProblems(review));
  const reported = new Set<number>();
  return {
    approvalReason: (approval) => approvalReason(review, approval, reported),
    findings: () => ({ attested: unlistedDecisions(review, reported), problems: [...problems] }),
    personGate: (stage, at) => {
      const problem = passProblem(review, stage, at);
      if (problem !== null) problems.add(problem);
    },
  };
}

async function judged(
  source: SigningSource,
  record: TaskRecord,
  baseline: TaskRecord | null,
): Promise<Map<number, Judgement>> {
  const held = new Set((baseline?.approvals ?? []).map((approval) => stableLine(approval)));
  const length = baseline?.history.length ?? 0;
  const approvalOf = ({ index, kind }: DecisionAt): Approval | undefined =>
    kind === "stage" ? approvalAt(record, index) : undefined;
  const isFresh = (decision: DecisionAt): boolean => {
    const approval = approvalOf(decision);
    return decision.index >= length || (approval !== undefined && !held.has(stableLine(approval)));
  };
  const decisions = await judgedDecisions(record, (decision, inForce) => {
    const verify = verifierOf(source, source.timed || !isFresh(decision));
    return backingOf(record, decision.index, decision.kind, verify, { approval: approvalOf(decision), inForce });
  });
  return new Map(decisions.map((decision) => [decision.index, { ...decision, fresh: isFresh(decision) }]));
}

function verifierOf(source: SigningSource, timed: boolean): Verifier {
  return (entry) => {
    if (source.timed && !listsPrincipal(source.signers ?? "", entry.signer)) {
      return Promise.resolve({ ok: false, reason: UNLISTED });
    }
    const at = timed ? { at: entry.at } : {};
    return verifySignature({ allowedSigners: source.signers, entry, where: source.label, ...at });
  };
}

function requiredProblems(review: Review): string[] {
  if (!review.source.required) return [];
  const { judgements, record } = review;
  const unbacked = [...judgements.values()].flatMap(({ backing, fresh, ...judgement }) =>
    !fresh || backing.problem === null ? [] : [problemText(review, judgement, backing.problem)],
  );
  const withdrawn = record.approvals.flatMap((approval) => {
    const judgement = judgements.get(approvalIndex(record, approval));
    const amended = judgement === undefined ? undefined : withdrawingEvent(record.history, judgement.index);
    if (judgement === undefined || amended === undefined) return [];
    const counts = "it counts only when a person approves the stage again";
    return [`${labelOf(record, judgement)} was withdrawn by the contract change accepted at ${amended.at}; ${counts}`];
  });
  return [...unbacked, ...withdrawn];
}

function timedProblems(review: Review): string[] {
  const { judgements, record } = review;
  const failed = [...judgements.values()].flatMap(({ backing, ...judgement }) => {
    const { problem } = backing;
    if (problem === null || problem.kind === "missing" || isUnlisted(problem)) return [];
    return [problemText(review, judgement, problem)];
  });
  const stray = (record.signatures ?? []).flatMap((entry) => {
    const index = payloadIndex(entry);
    if (index !== null && judgements.get(index)?.kind === entry.kind) return [];
    const field = index === null ? "payload" : "index";
    return [`the ${entry.kind} decision of "${record.id}" at ${entry.at} does not match the signed payload: ${field}`];
  });
  return [...failed, ...stray];
}

function passProblem(review: Review, stage: string, at: string): string | null {
  const { baseline, judgements, record, source } = review;
  if (!source.required || baseline?.evidence.some((entry) => entry.stage === stage && entry.at === at) === true) {
    return null;
  }
  const found = record.history.findIndex(
    (event) => FINISH_EVENTS.has(event.type) && event.stage === stage && event.at === at,
  );
  const finish = found === NOT_FOUND ? record.history.length : found;
  const after = lastAmendedBefore(record.history, finish);
  const signed = [...judgements.values()].some(
    ({ backing, event, index, kind }) =>
      kind === "stage" && event.stage === stage && index > after && index < finish && backing.problem === null,
  );
  return signed
    ? null
    : `stage ${stage} of "${record.id}" passed without a signed approval made after its last accepted change`;
}

function approvalReason(review: Review, approval: Approval, reported: Set<number>): string {
  const prefix = `approved by ${approval.by} at ${approval.at}`;
  const judgement = review.judgements.get(approvalIndex(review.record, approval));
  const backing = judgement?.backing;
  if (judgement === undefined || backing === undefined || backing.entry === null) return `${prefix}; ${NOT_SIGNED}`;
  if (backing.problem === null) return `${prefix}; signed by ${backing.entry.signer}`;
  if (!isUnlisted(backing.problem)) return `${prefix}; ${NOT_SIGNED}`;
  reported.add(judgement.index);
  return `${prefix}; signed by ${backing.entry.signer}, ${NO_LONGER_LISTED}`;
}

function unlistedDecisions(review: Review, reported: ReadonlySet<number>): AttestedGate[] {
  return [...review.judgements.values()].flatMap(({ backing, event, index, kind }) => {
    if (reported.has(index) || backing.entry === null || backing.problem === null || !isUnlisted(backing.problem)) {
      return [];
    }
    const reason = `the ${kind} decision at ${event.at} is signed by ${backing.entry.signer}, ${NO_LONGER_LISTED}`;
    return [{ gate: "decision" as const, reason, stage: stageAt(review, index) }];
  });
}

function problemText(review: Review, judgement: Pick<Judgement, "event" | "kind">, problem: BackingProblem): string {
  const label = labelOf(review.record, judgement);
  const { source } = review;
  switch (problem.kind) {
    case "missing":
      return `${label} carries no signature, but decisions.signing is required at ${source.label}`;
    case "mismatch":
      return `${label} does not match the signed payload: ${problem.fields.join(", ")}`;
    case "invalid":
      return `${label} carries a signature that does not verify against ${ALLOWED_SIGNERS_PATH} at ${source.label}: ${problem.reason}`;
  }
}

function labelOf(record: TaskRecord, { event, kind }: Pick<Judgement, "event" | "kind">): string {
  const stage = kind === "stage" ? ` (stage ${event.stage ?? ""})` : "";
  return `the ${kind} decision of "${record.id}" at ${event.at}${stage}`;
}

function withdrawingEvent(history: readonly HistoryEvent[], index: number): HistoryEvent | undefined {
  const stage = history[index]?.stage ?? null;
  for (const event of history.slice(index + 1)) {
    if (FINISH_EVENTS.has(event.type) && event.stage === stage) return undefined;
    if (event.type === DECISION_EVENTS.contract) return event;
  }
  return undefined;
}

function approvalAt(record: TaskRecord, index: number): Approval | undefined {
  return record.approvals.find((approval) => approvalIndex(record, approval) === index);
}

function stageAt(review: Review, index: number): string {
  const { currentStage, record } = review;
  const event = record.history[index];
  if (event?.stage !== null && event?.stage !== undefined) return event.stage;
  const passed = record.history.slice(0, index).filter((candidate) => candidate.type === "advanced").length;
  return record.evidence[passed]?.stage ?? currentStage;
}

function isUnlisted(problem: BackingProblem): boolean {
  return problem.kind === "invalid" && problem.reason === UNLISTED;
}
