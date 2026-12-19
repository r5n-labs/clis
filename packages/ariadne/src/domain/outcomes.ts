import type { Approval, GateResult, Note, NoteAuthor, TaskRecord } from "./types";

export type StageClass = "passed" | "failed" | "escalated" | "waiting" | "unavailable";
export type GateClass = "people" | "unavailable" | "escalate" | "verdict";
export type ReviewSummaryKind = "passed" | "failed" | "escalated" | "unavailable";
export type AriFileHeld = "local text" | "private data";

export const RUN_NOTE_AUTHOR: NoteAuthor = "run";
export const RUN_BLOCK_AUTHOR = "ari run";
export const REVIEWER_ASKS = "The reviewer asks: ";

const REVIEW_SUMMARY_HEAD = "the review agent ";
const ARI_FILES_HEAD = "changed .ari or instruction";
const ARI_FILE_ONE = "file holds";
const ARI_FILES_MANY = "files hold";
const ARI_FILES_HELD: readonly AriFileHeld[] = ["local text", "private data"];
const ARI_FILES_SUMMARY = new RegExp(
  `; \\d+ ${ARI_FILES_HEAD.replaceAll(".", "\\.")} (?:${ARI_FILE_ONE}|${ARI_FILES_MANY}) (?:${ARI_FILES_HELD.join("|")})$`,
);
const QUESTION_PREFIX = "question: ";
const REVIEW_SUMMARY_TAILS: Record<ReviewSummaryKind, string> = {
  escalated: "asks a person to decide",
  failed: "failed the change",
  passed: "passed the change",
  unavailable: "gave no verdict",
};
const REVIEW_SUMMARY_KINDS = Object.keys(REVIEW_SUMMARY_TAILS) as ReviewSummaryKind[];

export function reviewSummary(agent: string, kind: ReviewSummaryKind): string {
  return `${REVIEW_SUMMARY_HEAD}${agent} ${REVIEW_SUMMARY_TAILS[kind]}`;
}

export function reviewSummaryKind(summary: string): ReviewSummaryKind | null {
  if (!summary.startsWith(REVIEW_SUMMARY_HEAD)) return null;
  return REVIEW_SUMMARY_KINDS.find((kind) => summary.endsWith(` ${REVIEW_SUMMARY_TAILS[kind]}`)) ?? null;
}

export function reviewSummaryAgent(summary: string): string | null {
  const tail = ` ${REVIEW_SUMMARY_TAILS.passed}`;
  if (!summary.startsWith(REVIEW_SUMMARY_HEAD) || !summary.endsWith(tail)) return null;
  const agent = summary.slice(REVIEW_SUMMARY_HEAD.length, -tail.length);
  return agent.length === 0 ? null : agent;
}

export function questionDetail(question: string): string {
  return `${QUESTION_PREFIX}${question}`;
}

export function escalationQuestion(gate: GateResult): string | null {
  if (gate.gate !== "review" || gate.ok || reviewSummaryKind(gate.summary) !== "escalated") return null;
  const first = gate.details[0];
  if (first === undefined || !first.startsWith(QUESTION_PREFIX)) return null;
  const question = first.slice(QUESTION_PREFIX.length).trim();
  return question.length === 0 ? null : question;
}

export function ariFilesHeld(files: number, held: AriFileHeld): string {
  return `${files} ${ARI_FILES_HEAD} ${files === 1 ? ARI_FILE_ONE : ARI_FILES_MANY} ${held}`;
}

export function gateClass(gate: GateResult): GateClass {
  if (ARI_FILES_SUMMARY.test(gate.summary)) return "verdict";
  if (gate.gate === "approval") return "people";
  if (gate.gate !== "review") return "verdict";
  if (gate.checks.length === 0) return "people";
  if (reviewSummaryKind(gate.summary) === "unavailable") return "unavailable";
  return escalationQuestion(gate) === null ? "verdict" : "escalate";
}

export function classifyStage(gates: readonly GateResult[]): StageClass {
  const classes = new Set(gates.filter((gate) => !gate.ok).map(gateClass));
  if (classes.size === 0) return "passed";
  if (classes.has("verdict")) return "failed";
  if (classes.has("escalate")) return "escalated";
  return classes.has("people") ? "waiting" : "unavailable";
}

export function escalationOf(gates: readonly GateResult[]): { question: string; by: string } | null {
  for (const gate of gates) {
    const question = escalationQuestion(gate);
    if (question !== null) return { by: gate.checks[0]?.name ?? "review", question };
  }
  return null;
}

export function unavailableProblems(gates: readonly GateResult[]): string[] {
  return gates.filter((gate) => !gate.ok && gateClass(gate) === "unavailable").flatMap((gate) => gate.details);
}

export function holdsWaitingResult(record: TaskRecord, stage: string): boolean {
  const failure = record.lastFailure;
  if (failure === null || failure.stage !== stage) return false;
  const classes = failure.gates.filter((gate) => !gate.ok).map(gateClass);
  return classes.includes("people") && classes.every((kind) => kind === "people" || kind === "unavailable");
}

export function approvalsSinceWait(record: TaskRecord, stage: string): Approval[] {
  const since = record.lastFailure?.at ?? "";
  return record.approvals.filter((approval) => approval.stage === stage && approval.at > since);
}

export function notesSinceWait(record: TaskRecord): Note[] {
  const since = record.lastFailure?.at ?? "";
  return record.notes.filter((note) => note.by !== RUN_NOTE_AUTHOR && note.at > since);
}

export function isWaiting(record: TaskRecord, stage: string): boolean {
  return (
    record.status === "active" &&
    holdsWaitingResult(record, stage) &&
    approvalsSinceWait(record, stage).length === 0 &&
    notesSinceWait(record).length === 0
  );
}

export function waitingInstruction(id: string, stage: string): string {
  return `Stage ${stage} of ${id} waits for a person: ask a person to run 'ari approve ${id}'.`;
}
