import { TASK_STATUSES } from "../../domain/types";
import {
  childPath,
  readEnum,
  readList,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readRequired,
  readString,
  readStringList,
  ValidationError,
  withValidation,
} from "../../domain/validate";
import { readNote } from "../record-schema";
import { readFileSnapshot, readSha256 } from "../sleep-ledger-schema";
import {
  type RestoredFile,
  SNAPSHOT_KINDS,
  SNAPSHOT_TRIGGERS,
  SNAPSHOT_VERSION,
  type SnapshotArtifact,
  type SnapshotContext,
  type SnapshotContract,
  type SnapshotEntry,
  type SnapshotRecord,
} from "./types";

const BASE_KEYS = ["version", "id", "at", "kind", "task", "pruned"];
const SAVE_KEYS = [...BASE_KEYS, "trigger", "reason", "contract", "record", "artifacts", "notes", "context"];
const RESTORE_KEYS = [...BASE_KEYS, "restores", "written"];
const PATH_SEPARATOR = "/";
const PARENT_SEGMENT = "..";
const FORBIDDEN_PATH_CHARACTERS = /[\\\0]/;

export function parseSnapshotEntry(value: unknown, file: string, hint: string): SnapshotEntry {
  return withValidation(`snapshot entry ${file}`, hint, () => readEntry(value));
}

function readEntry(value: unknown): SnapshotEntry {
  const head = readObject(value, "entry", SAVE_KEYS.concat(RESTORE_KEYS));
  const kind = readEnum(SNAPSHOT_KINDS, head.kind, "kind");
  const version = readNonNegativeInteger(head.version, "version");
  if (version !== SNAPSHOT_VERSION) throw new ValidationError(`version ${version} is not supported`);
  const common = {
    at: readString(head.at, "at"),
    id: readString(head.id, "id"),
    pruned: readStringList(head.pruned, "pruned"),
    task: readString(head.task, "task"),
    version: SNAPSHOT_VERSION,
  } as const;
  if (kind === "restore") {
    const raw = readObject(value, "entry", RESTORE_KEYS);
    return {
      ...common,
      kind,
      restores: readString(raw.restores, "restores"),
      written: readList(raw.written, "written", readRestored),
    };
  }
  const raw = readObject(value, "entry", SAVE_KEYS);
  return {
    ...common,
    artifacts: readList(raw.artifacts, "artifacts", readArtifact),
    context: readRequired(raw.context, "context", readContext),
    contract: readRequired(raw.contract, "contract", readContract),
    kind,
    notes: readList(raw.notes, "notes", readNote),
    reason: readNullableString(raw.reason, "reason"),
    record: readRequired(raw.record, "record", readRecord),
    trigger: readEnum(SNAPSHOT_TRIGGERS, raw.trigger, "trigger"),
  };
}

function readContract(value: unknown, path: string): SnapshotContract {
  const raw = readObject(value, path, ["sha256", "text"]);
  return {
    sha256: readSha256(raw.sha256, childPath(path, "sha256")),
    text: readString(raw.text, childPath(path, "text")),
  };
}

function readRecord(value: unknown, path: string): SnapshotRecord {
  const raw = readObject(value, path, ["pack", "stage", "stageName", "status"]);
  return {
    pack: readString(raw.pack, childPath(path, "pack")),
    stage: readNonNegativeInteger(raw.stage, childPath(path, "stage")),
    stageName: readNullableString(raw.stageName, childPath(path, "stageName")),
    status: readEnum(TASK_STATUSES, raw.status, childPath(path, "status")),
  };
}

function readArtifact(value: unknown, path: string): SnapshotArtifact {
  const raw = readObject(value, path, ["path", "file"]);
  return {
    file: readRequired(raw.file, childPath(path, "file"), readFileSnapshot),
    path: readRelativePath(raw.path, childPath(path, "path")),
  };
}

function readContext(value: unknown, path: string): SnapshotContext {
  const raw = readObject(value, path, ["budget", "estimatedTokens", "knowledge", "sha256", "text"]);
  return {
    budget: readNonNegativeInteger(raw.budget, childPath(path, "budget")),
    estimatedTokens: readNonNegativeInteger(raw.estimatedTokens, childPath(path, "estimatedTokens")),
    knowledge: readStringList(raw.knowledge, childPath(path, "knowledge")),
    sha256: readSha256(raw.sha256, childPath(path, "sha256")),
    text: readString(raw.text, childPath(path, "text")),
  };
}

function readRestored(value: unknown, path: string): RestoredFile {
  const raw = readObject(value, path, ["path", "before", "sha256"]);
  return {
    before: raw.before === null ? null : readFileSnapshot(raw.before, childPath(path, "before")),
    path: readRelativePath(raw.path, childPath(path, "path")),
    sha256: readSha256(raw.sha256, childPath(path, "sha256")),
  };
}

function readRelativePath(value: unknown, path: string): string {
  const text = readString(value, path);
  const escapes =
    text.length === 0 || text.startsWith(PATH_SEPARATOR) || text.split(PATH_SEPARATOR).includes(PARENT_SEGMENT);
  if (escapes || FORBIDDEN_PATH_CHARACTERS.test(text)) {
    throw new ValidationError(`${path} must be a path inside the repository, got ${JSON.stringify(text)}`);
  }
  return text;
}
