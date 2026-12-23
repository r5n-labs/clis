import { Exit } from "@r5n/cli-core";
import { answerCommand, blockCommand, startCommand } from "./commands";
import { compareStrings } from "./compare";
import { sha256Hex } from "./hash";
import { stableStringify } from "./json";
import { RUN_BLOCK_AUTHOR } from "./outcomes";
import { redactPrivate } from "./privacy";
import { withoutLocalIds } from "./quote";
import type {
  ApprovedStage,
  FailedAttempt,
  GateResult,
  HistoryEvent,
  HistoryType,
  JournalEvent,
  NoteAuthor,
  SignatureEntry,
  StageEvidence,
  TaskRecord,
  TaskStatus,
} from "./types";

export const BUDGET_EXHAUSTED = "attempt budget exhausted";
const FAILED_ATTEMPTS_STAT = "failedAttempts";
const FOLDED_DIGEST_STAT = "foldedDigest";
const DERIVED_STATS: ReadonlySet<string> = new Set([FAILED_ATTEMPTS_STAT, FOLDED_DIGEST_STAT]);
const DIGEST_HEX_DIGITS = 12;
const HEX_RADIX = 16;
const NO_MARKER = -1;
const LINE_BREAK = "\n";
const NULL_TEXT = "null";
const TESTS_GROUP = 4;
const AMENDED_DETAIL =
  / \(contract ([0-9a-f]{64}), (?:gates ([0-9a-f]{64}|null), )?locks ([0-9a-f]{64}), tests ([0-9a-f]{64})(?:, base ([0-9a-f]+|null) -> ([0-9a-f]+))?\)$/;

export type AmendedValues = {
  contractHash: string;
  gatesHash: string | null | undefined;
  locksDigest: string;
  base: { from: string | null; to: string } | null;
};

export type AmendedText = { reason: string; testsDigest: string };

export type FrozenHashes = {
  contractHash: string;
  gatesHash: string | null;
  lockHashes: Record<string, string>;
  stageTestHashes: Record<string, string>;
};

export type Amendment = FrozenHashes & { reason: string; stage: string | null; base: string | null };

type EventDetails = { stage?: string | null; detail?: string | null; by?: string | null };

const STATUS_HINTS: Record<TaskStatus, (id: string) => string> = {
  active: () => "Run 'ari done' to finish the current stage",
  blocked: (id) => `A person answers it with '${answerCommand(id)}'`,
  done: () => "Done tasks are final; create a follow-up with 'ari task --new \"<title>\"'",
  draft: (id) => `Complete the contract, then run '${startCommand(id)}'`,
  ready: (id) => `Run '${startCommand(id)}'`,
};

function historyEvent(type: HistoryType, at: string, details: EventDetails = {}): HistoryEvent {
  return { at, by: details.by ?? null, detail: details.detail ?? null, stage: details.stage ?? null, type };
}

export function newRecord(id: string, at: string): TaskRecord {
  return {
    approvals: [],
    attempts: 0,
    base: null,
    contractHash: null,
    evidence: [],
    gatesHash: null,
    history: [historyEvent("created", at)],
    id,
    journalStats: null,
    knowledgeUsed: [],
    lastFailure: null,
    lockHashes: {},
    notes: [],
    question: null,
    stage: 0,
    stageTestHashes: {},
    status: "draft",
  };
}

export function isUntouched(record: TaskRecord): boolean {
  const created = record.history[0]?.at ?? "";
  return stableStringify(record) === stableStringify(newRecord(record.id, created));
}

export function markReady(record: TaskRecord, at: string): TaskRecord {
  requireStatus(record, ["draft"], "mark ready");
  return { ...record, history: [...record.history, historyEvent("ready", at)], status: "ready" };
}

export function start(record: TaskRecord, base: string, frozen: FrozenHashes, at: string): TaskRecord {
  requireStatus(record, ["ready"], "start");
  return {
    ...record,
    attempts: 0,
    ...frozenCopy(frozen),
    base,
    history: [...record.history, historyEvent("started", at, { detail: base })],
    stage: 0,
    status: "active",
  };
}

export type Redact = (text: string) => string;

export function withPrivateRedaction(redact: Redact): Redact {
  return (text) => redactPrivate(redact(text));
}

export function recordStageSuccess(
  record: TaskRecord,
  evidence: StageEvidence,
  stageCount: number,
  nextStageTestHashes: Record<string, string>,
  redact: Redact = withoutLocalIds,
): TaskRecord {
  requireStatus(record, ["active"], "record a passed stage for");
  if (!Number.isInteger(stageCount) || record.stage >= stageCount) {
    throw new Error(`Stage ${record.stage} of task "${record.id}" is outside a pack of ${stageCount} stages`);
  }
  const finished = record.stage + 1 >= stageCount;
  const event = historyEvent(finished ? "done" : "advanced", evidence.at, { stage: evidence.stage });
  return {
    ...record,
    evidence: [...record.evidence, { ...evidence, gates: committedText(evidence.gates, redact) }],
    history: [...record.history, event],
    lastFailure: null,
    stage: finished ? record.stage : record.stage + 1,
    stageTestHashes: { ...nextStageTestHashes },
    status: finished ? "done" : "active",
  };
}

export function recordFailure(
  record: TaskRecord,
  attempt: FailedAttempt,
  budget: number,
  redact: Redact = withoutLocalIds,
): TaskRecord {
  requireStatus(record, ["active"], "record a failed attempt for");
  if (!Number.isInteger(budget) || budget <= 0) throw new Error(`Attempt budget must be a positive integer: ${budget}`);
  const attempts = record.attempts + 1;
  const failing = attempt.gates.filter((gate) => !gate.ok).map((gate) => gate.gate);
  const failed = historyEvent("failed", attempt.at, {
    detail: `attempt ${attempts} of ${budget}: ${failing.join(", ") || "no failing gate recorded"}`,
    stage: attempt.stage,
  });
  const exhausted = attempts >= budget;
  const blocked = historyEvent("blocked", attempt.at, { detail: BUDGET_EXHAUSTED, stage: attempt.stage });
  return {
    ...record,
    attempts,
    history: exhausted ? [...record.history, failed, blocked] : [...record.history, failed],
    lastFailure: committedAttempt(attempt, redact),
    question: exhausted ? BUDGET_EXHAUSTED : record.question,
    status: exhausted ? "blocked" : "active",
  };
}

export function recordWaiting(
  record: TaskRecord,
  attempt: FailedAttempt,
  redact: Redact = withoutLocalIds,
): TaskRecord {
  requireStatus(record, ["active"], "record a waiting stage for");
  return { ...record, lastFailure: committedAttempt(attempt, redact) };
}

function committedAttempt(attempt: FailedAttempt, redact: Redact): FailedAttempt {
  return { ...attempt, gates: committedText(attempt.gates, redact) };
}

export function committedText(gates: readonly GateResult[], redact: Redact): GateResult[] {
  return gates.map((gate) => ({
    ...gate,
    checks: gate.checks.map((check) => ({ ...check, outputTail: redact(check.outputTail) })),
    details: gate.details.map(redact),
    summary: redact(gate.summary),
  }));
}

export function amend(record: TaskRecord, amendment: Amendment, at: string): TaskRecord {
  requireStatus(record, ["draft", "ready", "active", "blocked", "done"], "amend");
  const why = requireText(amendment.reason, "Amending a task needs a reason", "Pass --reason <text>");
  const moved = amendment.base !== null && amendment.base !== record.base;
  if (moved) requireStatus(record, ["active", "blocked"], "move the base of");
  const base = moved ? amendment.base : record.base;
  const digests = `gates ${amendment.gatesHash}, locks ${frozenDigest(amendment.lockHashes)}, tests ${frozenDigest(amendment.stageTestHashes)}`;
  const rebased = moved ? `, base ${record.base} -> ${base}` : "";
  const detail = `${why} (contract ${amendment.contractHash}, ${digests}${rebased})`;
  return {
    ...record,
    ...frozenCopy(amendment),
    approvals: record.approvals.filter((approval) => approval.stage !== amendment.stage),
    base,
    history: [...record.history, historyEvent("amended", at, { detail })],
  };
}

export function changesAfterDone(record: TaskRecord): HistoryEvent[] {
  if (record.status !== "done") return [];
  const finished = record.history.findLastIndex((event) => event.type === "done");
  if (finished === NO_MARKER) return [];
  return record.history.slice(finished + 1).filter((event) => event.type === "amended");
}

export function block(
  record: TaskRecord,
  reason: string,
  at: string,
  by: string | null = null,
  redact: Redact = withoutLocalIds,
): TaskRecord {
  requireStatus(record, ["active"], "block");
  const question = redact(
    requireText(reason, "Blocking a task needs a question for a person", `Run '${blockCommand(record.id)}'`),
  );
  return {
    ...record,
    history: [...record.history, historyEvent("blocked", at, { by, detail: question })],
    question,
    status: "blocked",
  };
}

export function blockedByRun(record: TaskRecord): boolean {
  return record.history.findLast((event) => event.type === "blocked")?.by === RUN_BLOCK_AUTHOR;
}

export function resolve(record: TaskRecord, answer: string, at: string): TaskRecord {
  requireStatus(record, ["blocked"], "resolve");
  const text = requireText(answer, "Resolving a task needs an answer", "Pass --answer <text>");
  return {
    ...record,
    attempts: 0,
    history: [...record.history, historyEvent("resolved", at, { detail: text })],
    notes: [...record.notes, { at, promoted: !blockedByRun(record), text }],
    question: null,
    status: "active",
  };
}

export function approve(record: TaskRecord, approved: ApprovedStage, at: string): TaskRecord {
  requireStatus(record, ["active"], "approve");
  const { artifactHashes, stage, treeHash } = approved;
  const by = requireText(
    approved.by,
    "An approval needs the approver's name",
    "Set git user.name so the approval records who gave it",
  );
  return {
    ...record,
    approvals: [...record.approvals, { artifactHashes: { ...artifactHashes }, at, by, stage, treeHash }],
    history: [...record.history, historyEvent("approved", at, { by, stage })],
  };
}

export function addNote(record: TaskRecord, text: string, at: string, by: NoteAuthor | null = null): TaskRecord {
  const note = requireText(text, "A note needs text", "Pass the note text as an argument");
  const author = by === null ? {} : { by };
  return { ...record, notes: [...record.notes, { at, promoted: false, text: note, ...author }] };
}

export function withJournalStats(record: TaskRecord, journal: readonly JournalEvent[]): TaskRecord {
  const stats = record.journalStats ?? {};
  const counts = new Map<string, number>(Object.entries(stats).filter(([type]) => !DERIVED_STATS.has(type)));
  const digests = prefixDigests(journal);
  const folded = digests.lastIndexOf(stats[FOLDED_DIGEST_STAT] ?? NO_MARKER) + 1;
  for (const event of journal.slice(folded)) counts.set(event.type, (counts.get(event.type) ?? 0) + 1);
  const failed = record.history.filter((event) => event.type === "failed").length;
  const marker = digests.at(-1);
  const journalStats = {
    ...Object.fromEntries(counts),
    [FAILED_ATTEMPTS_STAT]: failed,
    ...(marker === undefined ? {} : { [FOLDED_DIGEST_STAT]: marker }),
  };
  return { ...record, journalStats };
}

function prefixDigests(journal: readonly JournalEvent[]): number[] {
  const hasher = new Bun.CryptoHasher("sha256");
  return journal.map((event) => {
    hasher.update(`${stableStringify(event)}${LINE_BREAK}`);
    return Number.parseInt(hasher.copy().digest("hex").slice(0, DIGEST_HEX_DIGITS), HEX_RADIX);
  });
}

export function withKnowledgeUsed(record: TaskRecord, ids: readonly string[]): TaskRecord {
  const used = [...new Set([...record.knowledgeUsed, ...ids])].sort(compareStrings);
  return { ...record, knowledgeUsed: used };
}

export function markNotesPromoted(record: TaskRecord, indices: readonly number[]): TaskRecord {
  const hint = `Run 'ari memory --sleep' to list the unpromoted notes of "${record.id}"`;
  for (const index of indices) {
    const note = record.notes[index];
    if (note === undefined) throw new Exit(`Task "${record.id}" has no note ${index}`, hint);
    if (note.promoted) throw new Exit(`Note ${index} of task "${record.id}" is already promoted`, hint);
  }
  const promoted = new Set(indices);
  return {
    ...record,
    notes: record.notes.map((note, index) => (promoted.has(index) ? { ...note, promoted: true } : note)),
  };
}

export function unmarkNotesPromoted(record: TaskRecord, indices: readonly number[]): TaskRecord {
  const reopened = new Set(indices);
  return {
    ...record,
    notes: record.notes.map((note, index) => (reopened.has(index) ? { ...note, promoted: false } : note)),
  };
}

function frozenCopy({ contractHash, gatesHash, lockHashes, stageTestHashes }: FrozenHashes): FrozenHashes {
  return { contractHash, gatesHash, lockHashes: { ...lockHashes }, stageTestHashes: { ...stageTestHashes } };
}

export function frozenDigest(hashes: Record<string, string>): string {
  return sha256Hex(stableStringify(hashes));
}

export function amendedValues(event: HistoryEvent): AmendedValues | null {
  if (event.type !== "amended" || event.detail === null) return null;
  const [contractHash, gates, locksDigest, , from, to] = AMENDED_DETAIL.exec(event.detail)?.slice(1) ?? [];
  if (contractHash === undefined || locksDigest === undefined) return null;
  const gatesHash = gates === undefined ? undefined : gates === NULL_TEXT ? null : gates;
  const base = to === undefined ? null : { from: from === NULL_TEXT || from === undefined ? null : from, to };
  return { base, contractHash, gatesHash, locksDigest };
}

export function amendedText(event: HistoryEvent): AmendedText | null {
  if (event.type !== "amended" || event.detail === null) return null;
  const match = AMENDED_DETAIL.exec(event.detail);
  const testsDigest = match?.[TESTS_GROUP];
  if (match === null || testsDigest === undefined) return null;
  return { reason: event.detail.slice(0, match.index), testsDigest };
}

export function withSignature(record: TaskRecord, entry: SignatureEntry): TaskRecord {
  const signatures = [...(record.signatures ?? []), entry].sort((left, right) => compareStrings(left.at, right.at));
  return { ...record, signatures };
}

function requireStatus(record: TaskRecord, allowed: readonly TaskStatus[], action: string): void {
  if (allowed.includes(record.status)) return;
  throw new Exit(
    `Cannot ${action} task "${record.id}": it is ${record.status}, not ${allowed.join(" or ")}`,
    STATUS_HINTS[record.status](record.id),
  );
}

function requireText(text: string, message: string, hint: string): string {
  const trimmed = text.trim();
  if (trimmed.length === 0) throw new Exit(message, hint);
  return trimmed;
}
