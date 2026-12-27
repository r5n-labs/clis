import {
  type Approval,
  type CheckEvidence,
  DECISION_KINDS,
  type FailedAttempt,
  type GateKind,
  type GateResult,
  HISTORY_TYPES,
  type HistoryEvent,
  JOURNAL_EVENT_TYPES,
  type JournalEvent,
  NOTE_AUTHORS,
  type Note,
  type SignatureEntry,
  type StageEvidence,
  TASK_STATUSES,
  type TaskRecord,
} from "../domain/types";
import {
  childPath,
  readBoolean,
  readEnum,
  readList,
  readMap,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readOptional,
  readString,
  readStringList,
  ValidationError,
  withValidation,
} from "../domain/validate";

const STAGE_EXPECTATIONS = ["pass", "fail"] as const;
const GATE_KINDS: readonly GateKind[] = [
  "criteria",
  "checks",
  "invariants",
  "scope",
  "locked",
  "tests-unchanged",
  "regression",
  "artifact",
  "approval",
  "review",
  "command",
];
const RECORD_KEYS = [
  "approvals",
  "attempts",
  "base",
  "contractHash",
  "evidence",
  "gatesHash",
  "history",
  "id",
  "journalStats",
  "knowledgeUsed",
  "lastFailure",
  "lockHashes",
  "notes",
  "question",
  "stage",
  "stageTestHashes",
  "status",
  "signatures",
];
const SIGNATURE_KEYS = ["at", "kind", "payload", "signature", "signer"];
const CHECK_EVIDENCE_KEYS = [
  "command",
  "durationMs",
  "exitCode",
  "expect",
  "name",
  "ok",
  "outputSha256",
  "outputTail",
  "timedOut",
];
const COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;

export function parseRecord(id: string, value: unknown): TaskRecord {
  return withValidation(`task record "${id}"`, `Restore .ari/tasks/${id}.json from git; only ari writes it`, () => {
    const record = readRecord(value);
    if (record.id !== id) throw new ValidationError(`id is "${record.id}" but the file belongs to task "${id}"`);
    return record;
  });
}

export function parseJournalEvent(value: unknown): JournalEvent {
  const raw = readObject(value, "event", ["at", "detail", "task", "type"]);
  return {
    at: readString(raw.at, "at"),
    detail: Object.fromEntries(readMap(raw.detail, "detail", readDetailValue)),
    task: readString(raw.task, "task"),
    type: readEnum(JOURNAL_EVENT_TYPES, raw.type, "type"),
  };
}

function readRecord(value: unknown): TaskRecord {
  const raw = readObject(value, "record", RECORD_KEYS);
  return {
    approvals: readList(raw.approvals, "approvals", readApproval),
    attempts: readNonNegativeInteger(raw.attempts, "attempts"),
    base: readBase(raw.base, "base"),
    contractHash: readNullableString(raw.contractHash, "contractHash"),
    evidence: readList(raw.evidence, "evidence", readStageEvidence),
    gatesHash: readOptional(raw.gatesHash, null, (value) => readNullableString(value, "gatesHash")),
    history: readList(raw.history, "history", readHistoryEvent),
    id: readString(raw.id, "id"),
    journalStats: raw.journalStats === null ? null : readCounts(raw.journalStats, "journalStats"),
    knowledgeUsed: readStringList(raw.knowledgeUsed, "knowledgeUsed"),
    lastFailure: raw.lastFailure === null ? null : readFailedAttempt(raw.lastFailure, "lastFailure"),
    lockHashes: readHashes(raw.lockHashes, "lockHashes"),
    notes: readList(raw.notes, "notes", readNote),
    question: readNullableString(raw.question, "question"),
    stage: readNonNegativeInteger(raw.stage, "stage"),
    stageTestHashes: readHashes(raw.stageTestHashes, "stageTestHashes"),
    status: readEnum(TASK_STATUSES, raw.status, "status"),
    ...readSignatures(raw.signatures),
  };
}

function readBase(value: unknown, path: string): string | null {
  const base = readNullableString(value, path);
  if (base === null || COMMIT_HASH.test(base)) return base;
  throw new ValidationError(`${path} must be a full commit hash or null, got ${JSON.stringify(base)}`);
}

function readSignatures(value: unknown): Pick<TaskRecord, "signatures"> {
  if (value === undefined) return {};
  const signatures = readList(value, "signatures", readSignature);
  return signatures.length === 0 ? {} : { signatures };
}

function readSignature(value: unknown, path: string): SignatureEntry {
  const raw = readObject(value, path, SIGNATURE_KEYS);
  return {
    at: readString(raw.at, childPath(path, "at")),
    kind: readEnum(DECISION_KINDS, raw.kind, childPath(path, "kind")),
    payload: readString(raw.payload, childPath(path, "payload")),
    signature: readString(raw.signature, childPath(path, "signature")),
    signer: readString(raw.signer, childPath(path, "signer")),
  };
}

function readApproval(value: unknown, path: string): Approval {
  const raw = readObject(value, path, ["artifactHashes", "at", "by", "stage", "treeHash"]);
  return {
    artifactHashes: readOptional(raw.artifactHashes, {}, (hashes) =>
      readHashes(hashes, childPath(path, "artifactHashes")),
    ),
    at: readString(raw.at, childPath(path, "at")),
    by: readString(raw.by, childPath(path, "by")),
    stage: readString(raw.stage, childPath(path, "stage")),
    treeHash: readOptional(raw.treeHash, null, (hash) => readNullableString(hash, childPath(path, "treeHash"))),
  };
}

export function readNote(value: unknown, path: string): Note {
  const raw = readObject(value, path, ["at", "by", "promoted", "text"]);
  const by = raw.by === undefined ? {} : { by: readEnum(NOTE_AUTHORS, raw.by, childPath(path, "by")) };
  return {
    at: readString(raw.at, childPath(path, "at")),
    promoted: readBoolean(raw.promoted, childPath(path, "promoted")),
    text: readString(raw.text, childPath(path, "text")),
    ...by,
  };
}

function readHistoryEvent(value: unknown, path: string): HistoryEvent {
  const raw = readObject(value, path, ["at", "by", "detail", "stage", "type"]);
  return {
    at: readString(raw.at, childPath(path, "at")),
    by: readNullableString(raw.by, childPath(path, "by")),
    detail: readNullableString(raw.detail, childPath(path, "detail")),
    stage: readNullableString(raw.stage, childPath(path, "stage")),
    type: readEnum(HISTORY_TYPES, raw.type, childPath(path, "type")),
  };
}

function readStageEvidence(value: unknown, path: string): StageEvidence {
  const raw = readObject(value, path, ["at", "gates", "stage", "testHashes", "treeHash"]);
  return {
    at: readString(raw.at, childPath(path, "at")),
    gates: readList(raw.gates, childPath(path, "gates"), readGateResult),
    stage: readString(raw.stage, childPath(path, "stage")),
    testHashes: readHashes(raw.testHashes, childPath(path, "testHashes")),
    treeHash: readString(raw.treeHash, childPath(path, "treeHash")),
  };
}

function readFailedAttempt(value: unknown, path: string): FailedAttempt {
  const raw = readObject(value, path, ["at", "gates", "stage", "treeHash"]);
  return {
    at: readString(raw.at, childPath(path, "at")),
    gates: readList(raw.gates, childPath(path, "gates"), readGateResult),
    stage: readString(raw.stage, childPath(path, "stage")),
    treeHash: readString(raw.treeHash, childPath(path, "treeHash")),
  };
}

function readGateResult(value: unknown, path: string): GateResult {
  const raw = readObject(value, path, ["checks", "details", "gate", "ok", "summary"]);
  return {
    checks: readList(raw.checks, childPath(path, "checks"), readCheckEvidence),
    details: readStringList(raw.details, childPath(path, "details")),
    gate: readEnum(GATE_KINDS, raw.gate, childPath(path, "gate")),
    ok: readBoolean(raw.ok, childPath(path, "ok")),
    summary: readString(raw.summary, childPath(path, "summary")),
  };
}

function readCheckEvidence(value: unknown, path: string): CheckEvidence {
  const raw = readObject(value, path, CHECK_EVIDENCE_KEYS);
  const exitCodePath = childPath(path, "exitCode");
  return {
    command: readString(raw.command, childPath(path, "command")),
    durationMs: readNonNegativeInteger(raw.durationMs, childPath(path, "durationMs")),
    exitCode: raw.exitCode === null ? null : readNonNegativeInteger(raw.exitCode, exitCodePath),
    expect: readEnum(STAGE_EXPECTATIONS, raw.expect, childPath(path, "expect")),
    name: readString(raw.name, childPath(path, "name")),
    ok: readBoolean(raw.ok, childPath(path, "ok")),
    outputSha256: readString(raw.outputSha256, childPath(path, "outputSha256")),
    outputTail: readString(raw.outputTail, childPath(path, "outputTail")),
    timedOut: readBoolean(raw.timedOut, childPath(path, "timedOut")),
  };
}

function readHashes(value: unknown, path: string): Record<string, string> {
  return Object.fromEntries(readMap(value, path, readString));
}

function readCounts(value: unknown, path: string): Record<string, number> {
  return Object.fromEntries(readMap(value, path, readNonNegativeInteger));
}

function readDetailValue(value: unknown, path: string): JournalEvent["detail"][string] {
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return readStringList(value, path);
}
