import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  fsyncSync,
  ftruncateSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  type Stats,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { hasErrorCode } from "@r5n/cli-core";
import type { SlotHandle } from "../drivers/types";
import {
  type EntryProblem,
  entryProblem,
  isLedgerEventKind,
  LEDGER_VERSION,
  type LedgerEntry,
  nameableSlot,
} from "./ledger-schema";
import {
  awaitsDestroy,
  requestedSlot,
  type SlotEvent,
  type SlotRecord,
  SlotTransitionError,
  transition,
} from "./slot-machine";

export const LEDGER_SUBDIR = "ledger";
export const SLOT_LEDGER_FILE = "slots.jsonl";

const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const WRITABLE_BY_OTHERS = 0o022;
const LINE_FEED = 0x0a;
const SYMLINK_ERROR = "ELOOP";

export type LedgerFileProblem = "conflict" | "corrupt" | "unsafe";

export type LedgerEntryRefusal = "duplicate" | "invalid" | "secret-shaped" | "unknown-slot";

export type LedgerOptions = { now?: () => Date };

export type SlotLedger = {
  readonly droppedBytes: number;
  readonly path: string;
  destroyable(slot: SlotHandle): boolean;
  get(name: string): SlotRecord | undefined;
  record(name: string, event: SlotEvent): SlotRecord;
  request(slot: SlotHandle): SlotRecord;
  slots(): readonly SlotRecord[];
};

type Applied = { record: SlotRecord } | { refusal: "duplicate" | "unknown-slot" };

type FileMark = { dev: number; ino: number; size: number };

const REFUSAL_TEXT: Record<LedgerEntryRefusal, (field: string | undefined) => string> = {
  duplicate: () => "the ledger already holds a slot of that name",
  invalid: (field) => `${field} is not valid`,
  "secret-shaped": (field) => `${field} looks like a secret, which the ledger never stores`,
  "unknown-slot": () => "the ledger holds no slot of that name",
};

const REPLAY_TEXT: Record<Extract<LedgerEntryRefusal, "duplicate" | "unknown-slot">, string> = {
  duplicate: "requests a slot that an earlier line already requested",
  "unknown-slot": "changes a slot that no earlier line requested",
};

export class LedgerFileError extends Error {
  readonly _tag = "LedgerFileError";

  constructor(
    readonly path: string,
    readonly problem: LedgerFileProblem,
    readonly detail: string,
    readonly line?: number,
  ) {
    super(`Slot ledger ${path}${line === undefined ? "" : ` line ${line}`} ${detail}`);
    this.name = "LedgerFileError";
  }
}

export class LedgerEntryError extends Error {
  readonly _tag = "LedgerEntryError";

  constructor(
    readonly reason: LedgerEntryRefusal,
    readonly field: string | undefined,
    readonly slot: string | undefined,
    readonly event: string | undefined,
  ) {
    const subject = slot === undefined ? "a slot" : `slot ${slot}`;
    const action = event === undefined ? "an event" : `"${event}"`;
    super(`Refused to record ${action} for ${subject}: ${REFUSAL_TEXT[reason](field)}`);
    this.name = "LedgerEntryError";
  }
}

export function ledgerPath(home: string): string {
  return join(home, LEDGER_SUBDIR, SLOT_LEDGER_FILE);
}

export function openLedger(home: string, options: LedgerOptions = {}): SlotLedger {
  const now = options.now ?? (() => new Date());
  const path = ledgerPath(home);
  const loaded = load(path);
  const records = replay(path, loaded.text);
  let mark = loaded.mark;

  const write = (entry: LedgerEntry): SlotRecord => {
    const json = JSON.stringify(entry);
    const written: unknown = JSON.parse(json);
    const problem = entryProblem(written);
    if (problem) throw refused(written, problem.reason, problem.field);
    const valid = written as LedgerEntry;
    const applied = apply(records, valid);
    if ("refusal" in applied) throw refused(valid, applied.refusal, undefined);
    mark = appendLine(path, `${json}\n`, mark);
    records.set(valid.slot, applied.record);
    return applied.record;
  };
  const stamp = () => now().toISOString();

  return {
    destroyable: (slot) => {
      const record = records.get(slot.name);
      return record?.driver === slot.driver && record.pool === slot.pool && awaitsDestroy(record);
    },
    droppedBytes: loaded.droppedBytes,
    get: (name) => records.get(name),
    path,
    record: (name, event) => write({ at: stamp(), event, slot: name, v: LEDGER_VERSION }),
    request: (slot) =>
      write({
        at: stamp(),
        event: { driver: slot.driver, kind: "requested", pool: slot.pool },
        slot: slot.name,
        v: LEDGER_VERSION,
      }),
    slots: () => [...records.values()],
  };
}

function apply(records: ReadonlyMap<string, SlotRecord>, entry: LedgerEntry): Applied {
  const current = records.get(entry.slot);
  const { event } = entry;
  if (event.kind === "requested") {
    if (current) return { refusal: "duplicate" };
    return { record: requestedSlot({ driver: event.driver, name: entry.slot, pool: event.pool }, entry.at) };
  }
  if (!current) return { refusal: "unknown-slot" };
  return { record: transition(current, event, entry.at) };
}

function refused(entry: unknown, reason: LedgerEntryRefusal, field: string | undefined): LedgerEntryError {
  const { event, slot } = (entry ?? {}) as { event?: { kind?: unknown }; slot?: unknown };
  const kind = event?.kind;
  return new LedgerEntryError(reason, field, nameableSlot(slot), isLedgerEventKind(kind) ? kind : undefined);
}

function replay(path: string, text: string): Map<string, SlotRecord> {
  const records = new Map<string, SlotRecord>();
  const lines = text.split("\n").slice(0, -1);
  for (const [index, line] of lines.entries()) {
    const corrupt = (detail: string) => new LedgerFileError(path, "corrupt", detail, index + 1);
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw corrupt("is not JSON");
    }
    const problem = entryProblem(value);
    if (problem) throw corrupt(problemText(problem));
    const entry = value as LedgerEntry;
    let applied: Applied;
    try {
      applied = apply(records, entry);
    } catch (error) {
      if (error instanceof SlotTransitionError)
        throw corrupt(`asks for a change the slot cannot take: ${error.message}`);
      throw error;
    }
    if ("refusal" in applied) throw corrupt(REPLAY_TEXT[applied.refusal]);
    records.set(entry.slot, applied.record);
  }
  return records;
}

function problemText(problem: EntryProblem): string {
  return problem.reason === "secret-shaped"
    ? `holds a secret-shaped ${problem.field}`
    : `has an invalid ${problem.field}`;
}

export function readLedgerSlots(home: string): readonly SlotRecord[] {
  const path = ledgerPath(home);
  const directory = dirname(path);
  checkPrivate(directory, lstatSync(directory), "directory");
  const fd = openFile(path, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    checkPrivate(path, fstatSync(fd), "file");
    const content = readFileSync(fd);
    const size = content.lastIndexOf(LINE_FEED) + 1;
    return [...replay(path, content.subarray(0, size).toString("utf-8")).values()];
  } finally {
    closeSync(fd);
  }
}

function load(path: string): { droppedBytes: number; mark: FileMark; text: string } {
  const directory = dirname(path);
  mkdirSync(directory, { mode: PRIVATE_DIR, recursive: true });
  checkPrivate(directory, lstatSync(directory), "directory");
  const created = !existsSync(path);
  const fd = openFile(path, constants.O_RDWR | constants.O_CREAT | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(fd);
    checkPrivate(path, stats, "file");
    const content = readFileSync(fd);
    const size = content.lastIndexOf(LINE_FEED) + 1;
    const droppedBytes = content.length - size;
    if (droppedBytes > 0) {
      ftruncateSync(fd, size);
      fsyncSync(fd);
    }
    if (created) syncDirectory(directory);
    const mark = { dev: stats.dev, ino: stats.ino, size };
    return { droppedBytes, mark, text: content.subarray(0, size).toString("utf-8") };
  } finally {
    closeSync(fd);
  }
}

function appendLine(path: string, line: string, expected: FileMark): FileMark {
  const fd = openFile(path, constants.O_WRONLY | constants.O_APPEND | constants.O_NOFOLLOW);
  try {
    const stats = fstatSync(fd);
    if (stats.dev !== expected.dev || stats.ino !== expected.ino || stats.size !== expected.size) {
      throw new LedgerFileError(path, "conflict", "changed after it was read; open the ledger again");
    }
    const bytes = Buffer.from(line);
    let written = 0;
    while (written < bytes.length) written += writeSync(fd, bytes, written);
    fsyncSync(fd);
    return { ...expected, size: expected.size + bytes.length };
  } finally {
    closeSync(fd);
  }
}

function openFile(path: string, flags: number): number {
  try {
    return openSync(path, flags, PRIVATE_FILE);
  } catch (error) {
    if (hasErrorCode(error, SYMLINK_ERROR)) {
      throw new LedgerFileError(path, "unsafe", "is a symbolic link");
    }
    throw new Error(`Could not open the slot ledger ${path}`, { cause: error });
  }
}

function checkPrivate(path: string, stats: Stats, kind: "directory" | "file"): void {
  if (stats.isSymbolicLink()) throw new LedgerFileError(path, "unsafe", "is a symbolic link");
  const isKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
  if (!isKind) throw new LedgerFileError(path, "unsafe", `is not a ${kind === "file" ? "regular file" : kind}`);
  const uid = process.getuid?.();
  if (uid === undefined) throw new LedgerFileError(path, "unsafe", "cannot be checked for its owner on this platform");
  if (stats.uid !== uid) {
    throw new LedgerFileError(
      path,
      "unsafe",
      `is owned by uid ${stats.uid}, not by the user running Hydra (uid ${uid})`,
    );
  }
  if ((stats.mode & WRITABLE_BY_OTHERS) !== 0) {
    throw new LedgerFileError(path, "unsafe", "can be written by other users");
  }
}

function syncDirectory(directory: string): void {
  const fd = openSync(directory, constants.O_RDONLY);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
