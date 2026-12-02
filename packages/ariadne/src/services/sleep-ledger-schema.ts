import { KNOWLEDGE_KINDS } from "../domain/knowledge";
import {
  readBoolean,
  readEnum,
  readList,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readRequired,
  readString,
  readStringList,
  type UnknownRecord,
  ValidationError,
  withValidation,
} from "../domain/validate";
import {
  type FileSnapshot,
  LEDGER_KINDS,
  LEDGER_VERSION,
  type LedgerArchived,
  type LedgerCreated,
  type LedgerEntry,
  type LedgerFile,
  type PromotedNotes,
  type PrunedJournal,
  type RetireReason,
} from "./sleep-ledger-types";

const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const BASE_KEYS = ["version", "id", "at", "kind"];
const WORK_KEYS = [...BASE_KEYS, "forced", "reason", "proposal", "pruned", "archived", "created", "promoted"];
const UNDO_KEYS = [...BASE_KEYS, "undoes", "restored", "removed", "unpromoted"];
const RETIRE_REASONS: readonly RetireReason[] = ["duplicate", "decay", "budget", "merge", "proposal"];
const ORIGINS = ["merge", "promotion"] as const;
const ENCODINGS = ["utf8", "base64"] as const;

export function parseLedgerEntry(value: unknown, file: string, hint: string): LedgerEntry {
  return withValidation(`sleep ledger entry ${file}`, hint, () => readEntry(value));
}

function readEntry(value: unknown): LedgerEntry {
  const head = readObject(value, "entry", UNDO_KEYS.concat(WORK_KEYS));
  const kind = readEnum(LEDGER_KINDS, head.kind, "kind");
  const version = readNonNegativeInteger(head.version, "version");
  if (version !== LEDGER_VERSION) throw new ValidationError(`version ${version} is not supported`);
  const common = { at: readString(head.at, "at"), id: readString(head.id, "id"), version: LEDGER_VERSION } as const;
  if (kind === "undo") {
    const raw = readObject(value, "entry", UNDO_KEYS);
    return {
      ...common,
      kind,
      removed: readList(raw.removed, "removed", readFile),
      restored: readList(raw.restored, "restored", readFile),
      undoes: readString(raw.undoes, "undoes"),
      unpromoted: readList(raw.unpromoted, "unpromoted", readPromoted),
    };
  }
  const raw = readObject(value, "entry", WORK_KEYS);
  return {
    ...common,
    archived: readList(raw.archived, "archived", readArchived),
    created: readList(raw.created, "created", readCreated),
    forced: readBoolean(raw.forced, "forced"),
    kind,
    promoted: readList(raw.promoted, "promoted", readPromoted),
    proposal: raw.proposal === null ? null : readProposal(raw.proposal),
    pruned: readList(raw.pruned, "pruned", readPruned),
    reason: readNullableString(raw.reason, "reason"),
  };
}

function readArchived(value: unknown, path: string): LedgerArchived {
  const raw = readObject(value, path, ["id", "reason", "supersededBy", "original", "sha256"]);
  return {
    id: readString(raw.id, `${path}.id`),
    original: readRequired(raw.original, `${path}.original`, readFileSnapshot),
    reason: readEnum(RETIRE_REASONS, raw.reason, `${path}.reason`),
    sha256: readSha256(raw.sha256, `${path}.sha256`),
    supersededBy: readNullableString(raw.supersededBy, `${path}.supersededBy`),
  };
}

function readCreated(value: unknown, path: string): LedgerCreated {
  const raw = readObject(value, path, ["id", "kind", "origin", "replaces", "task", "notes", "sha256"]);
  return {
    id: readString(raw.id, `${path}.id`),
    kind: readEnum(KNOWLEDGE_KINDS, raw.kind, `${path}.kind`),
    notes: readList(raw.notes, `${path}.notes`, readNonNegativeInteger),
    origin: readEnum(ORIGINS, raw.origin, `${path}.origin`),
    replaces: readStringList(raw.replaces, `${path}.replaces`),
    sha256: readSha256(raw.sha256, `${path}.sha256`),
    task: readNullableString(raw.task, `${path}.task`),
  };
}

export function readFileSnapshot(value: unknown, path: string): FileSnapshot {
  const raw = readObject(value, path, ["sha256", "encoding", "content"]);
  return {
    content: readString(raw.content, `${path}.content`),
    encoding: readEnum(ENCODINGS, raw.encoding, `${path}.encoding`),
    sha256: readSha256(raw.sha256, `${path}.sha256`),
  };
}

function readFile(value: unknown, path: string): LedgerFile {
  const raw = readObject(value, path, ["id", "sha256"]);
  return { id: readString(raw.id, `${path}.id`), sha256: readSha256(raw.sha256, `${path}.sha256`) };
}

function readPromoted(value: unknown, path: string): PromotedNotes {
  const raw = readObject(value, path, ["task", "notes"]);
  return {
    notes: readList(raw.notes, `${path}.notes`, readNonNegativeInteger),
    task: readString(raw.task, `${path}.task`),
  };
}

function readPruned(value: unknown, path: string): PrunedJournal {
  const raw = readObject(value, path, ["task", "events"]);
  return { events: readNonNegativeInteger(raw.events, `${path}.events`), task: readString(raw.task, `${path}.task`) };
}

function readProposal(value: unknown): { sha256: string } {
  const raw: UnknownRecord = readObject(value, "proposal", ["sha256"]);
  return { sha256: readSha256(raw.sha256, "proposal.sha256") };
}

export function readSha256(value: unknown, path: string): string {
  const hash = readString(value, path);
  if (!SHA256_PATTERN.test(hash)) throw new ValidationError(`${path} must be a SHA-256 hex digest`);
  return hash;
}
