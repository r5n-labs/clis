import { KNOWLEDGE_KINDS } from "../../domain/knowledge";
import type { KnowledgeKind } from "../../domain/types";
import {
  readEnum,
  readList,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readString,
  ValidationError,
  withValidation,
} from "../../domain/validate";

export type ImportTier = "committed" | "local";
export type ImportDecision = "imported" | "rejected";
export type ImportedFile = { name: string; sha256: string; decision: ImportDecision };
export type ImportCreated = { id: string; tier: ImportTier; kind: KnowledgeKind; sha256: string; from: string[] };
export type ImportRemoved = { id: string; tier: ImportTier; sha256: string };
export type ImportEntry = {
  version: 1;
  id: string;
  at: string;
  kind: "import";
  source: "claude";
  directory: string;
  worktree: string;
  proposal: { sha256: string };
  reason: string | null;
  files: ImportedFile[];
  created: ImportCreated[];
};
export type ImportUndoEntry = {
  version: 1;
  id: string;
  at: string;
  kind: "undo";
  undoes: string;
  removed: ImportRemoved[];
  reopened: string[];
};
export type ImportLedgerEntry = ImportEntry | ImportUndoEntry;

export const IMPORT_LEDGER_VERSION = 1 as const;
export const IMPORT_SOURCES = ["claude"] as const;

const KINDS = ["import", "undo"] as const;
const TIERS: readonly ImportTier[] = ["committed", "local"];
const DECISIONS: readonly ImportDecision[] = ["imported", "rejected"];
const SHA256_PATTERN = /^[0-9a-f]{64}$/;
const BASE_KEYS = ["version", "id", "at", "kind"];
const IMPORT_KEYS = [...BASE_KEYS, "source", "directory", "worktree", "proposal", "reason", "files", "created"];
const UNDO_KEYS = [...BASE_KEYS, "undoes", "removed", "reopened"];

export function parseImportEntry(value: unknown, file: string, hint: string): ImportLedgerEntry {
  return withValidation(`import ledger entry ${file}`, hint, () => readEntry(value));
}

export function readSha256(value: unknown, path: string): string {
  const text = readString(value, path);
  if (!SHA256_PATTERN.test(text)) throw new ValidationError(`${path} must be a sha256 of 64 lower-case hex digits`);
  return text;
}

function readEntry(value: unknown): ImportLedgerEntry {
  const head = readObject(value, "entry", [...new Set([...IMPORT_KEYS, ...UNDO_KEYS])]);
  const version = readNonNegativeInteger(head.version, "version");
  if (version !== IMPORT_LEDGER_VERSION) throw new ValidationError(`version ${version} is not supported`);
  const kind = readEnum(KINDS, head.kind, "kind");
  const common = { at: readString(head.at, "at"), id: readString(head.id, "id"), version: IMPORT_LEDGER_VERSION };
  if (kind === "undo") {
    const raw = readObject(value, "entry", UNDO_KEYS);
    return {
      ...common,
      kind,
      removed: readList(raw.removed, "removed", readRemoved),
      reopened: readList(raw.reopened, "reopened", readSha256),
      undoes: readString(raw.undoes, "undoes"),
    };
  }
  const raw = readObject(value, "entry", IMPORT_KEYS);
  const proposal = readObject(raw.proposal, "proposal", ["sha256"]);
  return {
    ...common,
    created: readList(raw.created, "created", readCreated),
    directory: readString(raw.directory, "directory"),
    files: readList(raw.files, "files", readFile),
    kind,
    proposal: { sha256: readSha256(proposal.sha256, "proposal.sha256") },
    reason: readNullableString(raw.reason, "reason"),
    source: readEnum(IMPORT_SOURCES, raw.source, "source"),
    worktree: readString(raw.worktree, "worktree"),
  };
}

function readFile(value: unknown, path: string): ImportedFile {
  const raw = readObject(value, path, ["name", "sha256", "decision"]);
  return {
    decision: readEnum(DECISIONS, raw.decision, `${path}.decision`),
    name: readString(raw.name, `${path}.name`),
    sha256: readSha256(raw.sha256, `${path}.sha256`),
  };
}

function readCreated(value: unknown, path: string): ImportCreated {
  const raw = readObject(value, path, ["id", "tier", "kind", "sha256", "from"]);
  return {
    from: readList(raw.from, `${path}.from`, readSha256),
    id: readString(raw.id, `${path}.id`),
    kind: readEnum(KNOWLEDGE_KINDS, raw.kind, `${path}.kind`),
    sha256: readSha256(raw.sha256, `${path}.sha256`),
    tier: readEnum(TIERS, raw.tier, `${path}.tier`),
  };
}

function readRemoved(value: unknown, path: string): ImportRemoved {
  const raw = readObject(value, path, ["id", "tier", "sha256"]);
  return {
    id: readString(raw.id, `${path}.id`),
    sha256: readSha256(raw.sha256, `${path}.sha256`),
    tier: readEnum(TIERS, raw.tier, `${path}.tier`),
  };
}
