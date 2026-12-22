import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Exit, errorCode, errorMessage, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { sha256Hex } from "../domain/hash";
import { stableStringify } from "../domain/json";
import { compareTimestampIds, ENTRY_EXTENSION, nextTimestampIdAfter, timestampedFiles } from "./ledger-files";
import { PRIVATE_FILE_MODE, restrictDirectory } from "./private-files";
import { withLock } from "./record-lock";
import { parseLedgerEntry } from "./sleep-ledger-schema";
import {
  type FileSnapshot,
  LEDGER_VERSION,
  type LedgerBody,
  type LedgerEntry,
  type LedgerWorkEntry,
} from "./sleep-ledger-types";
import { writeExclusively } from "./store";

export const SLEEP_LEDGER_KEEP = 200;

const LEDGER_DIRECTORY = "sleep";
const LOCK_FILE = join("locks", "sleep.ledger.lock");
const LOCK_SUBJECT = "the sleep ledger";
const LEDGER_HINT = "Restore the file from a backup, or delete it to drop that entry from the sleep history";
const RERUN_HINT = "Run the command again; the journals that were pruned stay pruned";
const NOT_FOUND = "ENOENT";

function ledgerDirectory(state: string): string {
  return join(state, LEDGER_DIRECTORY);
}

export function withSleepLock<T>(state: string, use: () => T): T {
  return withLock(join(state, LOCK_FILE), LOCK_SUBJECT, use);
}

export function isWorkEntry(entry: LedgerEntry): entry is LedgerWorkEntry {
  return entry.kind !== "undo";
}

export function writeLedger(state: string, at: string, body: LedgerBody): LedgerEntry {
  const directory = ledgerDirectory(state);
  restrictDirectory(directory);
  const newest = ledgerIds(directory).at(-1);
  const id = nextTimestampIdAfter(at, newest, (candidate) => existsSync(ledgerPath(state, candidate)));
  const entry: LedgerEntry = { ...body, at, id, version: LEDGER_VERSION };
  writeExclusively(
    ledgerPath(state, id),
    stableStringify(entry),
    () => new Error(`The sleep ledger entry ${id} already exists`),
    PRIVATE_FILE_MODE,
  );
  return entry;
}

export function pruneLedger(state: string, keep: string): string[] {
  const directory = ledgerDirectory(state);
  let ids: string[];
  try {
    ids = ledgerIds(directory);
  } catch (error) {
    return [`ari could not list the sleep ledger ${directory} to remove its oldest entries (${errorMessage(error)})`];
  }
  const surplus = ids.filter((id) => id !== keep).slice(0, Math.max(0, ids.length - SLEEP_LEDGER_KEEP));
  return surplus.flatMap((id) => {
    const path = ledgerPath(state, id);
    try {
      rmSync(path, { force: true });
      return [];
    } catch (error) {
      return [`ari could not delete the old sleep ledger entry ${path} (${errorMessage(error)})`];
    }
  });
}

export function withWarnings<T extends { warnings?: string[] }>(result: T, warnings: readonly string[]): T {
  return warnings.length === 0 ? result : { ...result, warnings: [...warnings] };
}

export function isNoteSupersede(entry: LedgerEntry): boolean {
  return entry.kind === "apply" && entry.proposal === null;
}

export function changesKnowledge(entry: LedgerWorkEntry): boolean {
  return entry.archived.length > 0 || entry.created.length > 0 || entry.promoted.length > 0;
}

export function carryOutLogged(entry: LedgerEntry, work: () => void): void {
  try {
    work();
  } catch (error) {
    const undoable = isWorkEntry(entry) && changesKnowledge(entry);
    throw new Exit(
      `Sleep ledger entry ${entry.id} stopped half way: ${errorMessage(error)}`,
      undoable
        ? `Run 'ari memory --sleep --undo ${entry.id}' to reverse what it changed, then run the command again`
        : RERUN_HINT,
      FAILURE_EXIT_CODE,
      { cause: error, tag: "SleepInterrupted" },
    );
  }
}

export function readLedger(state: string): LedgerEntry[] {
  const directory = ledgerDirectory(state);
  return timestampedFiles(directory)
    .flatMap((name) => readEntryFile(join(directory, name), name) ?? [])
    .sort((left, right) => compareTimestampIds(left.id, right.id));
}

export function undoneBy(entries: readonly LedgerEntry[]): Map<string, string> {
  const undone = new Map<string, string>();
  for (const entry of entries) {
    if (entry.kind === "undo") undone.set(entry.undoes, entry.id);
  }
  return undone;
}

export function snapshotOf(bytes: Uint8Array): FileSnapshot {
  const buffer = Buffer.from(bytes);
  const text = buffer.toString("utf8");
  const exact = Buffer.from(text, "utf8").equals(buffer);
  return {
    content: exact ? text : buffer.toString("base64"),
    encoding: exact ? "utf8" : "base64",
    sha256: sha256Hex(bytes),
  };
}

export function snapshotBytes(snapshot: FileSnapshot): Buffer {
  return Buffer.from(snapshot.content, snapshot.encoding === "utf8" ? "utf8" : "base64");
}

export function digestOf(path: string): string {
  return sha256Hex(readFileSync(path));
}

export function hashOfFile(path: string): string | null {
  return existsSync(path) ? digestOf(path) : null;
}

function ledgerPath(state: string, id: string): string {
  return join(ledgerDirectory(state), `${id}${ENTRY_EXTENSION}`);
}

function ledgerIds(directory: string): string[] {
  return timestampedFiles(directory)
    .map((name) => name.slice(0, -ENTRY_EXTENSION.length))
    .sort(compareTimestampIds);
}

function readEntryFile(path: string, name: string): LedgerEntry | null {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`The sleep ledger entry ${path} is not valid JSON (${reason})`, LEDGER_HINT);
  }
  const entry = parseLedgerEntry(value, path, LEDGER_HINT);
  if (`${entry.id}${ENTRY_EXTENSION}` === name) return entry;
  throw new Exit(`The sleep ledger entry ${path} declares the id "${entry.id}"`, LEDGER_HINT);
}
