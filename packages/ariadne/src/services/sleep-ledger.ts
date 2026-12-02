import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { sha256Hex } from "../domain/hash";
import { stableStringify } from "../domain/json";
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

const LEDGER_DIRECTORY = "sleep";
const LOCK_FILE = join("locks", "sleep.ledger.lock");
const LOCK_SUBJECT = "the sleep ledger";
const LEDGER_EXTENSION = ".json";
const LEDGER_ID_PATTERN = /^(\d{8}T\d{9}Z)(?:-(\d+))?$/;
const NON_TIMESTAMP_CHARACTERS = /[^0-9TZ]/g;
const DECIMAL_RADIX = 10;
const LEDGER_HINT = "Restore the file from a backup, or delete it to drop that entry from the sleep history";

function ledgerDirectory(state: string): string {
  return join(state, LEDGER_DIRECTORY);
}

export function withSleepLock<T>(state: string, use: () => T): T {
  return withLock(join(state, LOCK_FILE), LOCK_SUBJECT, use);
}

export function isLedgerId(id: string): boolean {
  return LEDGER_ID_PATTERN.test(id);
}

export function isWorkEntry(entry: LedgerEntry): entry is LedgerWorkEntry {
  return entry.kind !== "undo";
}

export function writeLedger(state: string, at: string, body: LedgerBody): LedgerEntry {
  const directory = ledgerDirectory(state);
  mkdirSync(directory, { recursive: true });
  const base = at.replace(NON_TIMESTAMP_CHARACTERS, "");
  let suffix = 1;
  while (existsSync(ledgerPath(state, ledgerId(base, suffix)))) suffix++;
  const id = ledgerId(base, suffix);
  const entry: LedgerEntry = { ...body, at, id, version: LEDGER_VERSION };
  writeExclusively(
    ledgerPath(state, id),
    stableStringify(entry),
    () => new Error(`The sleep ledger entry ${id} already exists`),
  );
  return entry;
}

export function readLedger(state: string): LedgerEntry[] {
  const directory = ledgerDirectory(state);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(LEDGER_EXTENSION) && isLedgerId(name.slice(0, -LEDGER_EXTENSION.length)))
    .map((name) => readEntryFile(join(directory, name), name))
    .sort((left, right) => compareLedgerIds(left.id, right.id));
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

function ledgerId(base: string, suffix: number): string {
  return suffix === 1 ? base : `${base}-${suffix}`;
}

function ledgerPath(state: string, id: string): string {
  return join(ledgerDirectory(state), `${id}${LEDGER_EXTENSION}`);
}

function readEntryFile(path: string, name: string): LedgerEntry {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`The sleep ledger entry ${path} is not valid JSON (${reason})`, LEDGER_HINT);
  }
  const entry = parseLedgerEntry(value, path, LEDGER_HINT);
  if (`${entry.id}${LEDGER_EXTENSION}` === name) return entry;
  throw new Exit(`The sleep ledger entry ${path} declares the id "${entry.id}"`, LEDGER_HINT);
}

function compareLedgerIds(left: string, right: string): number {
  const [leftBase = "", leftSuffix = "1"] = ledgerParts(left);
  const [rightBase = "", rightSuffix = "1"] = ledgerParts(right);
  return (
    compareStrings(leftBase, rightBase) ||
    Number.parseInt(leftSuffix, DECIMAL_RADIX) - Number.parseInt(rightSuffix, DECIMAL_RADIX)
  );
}

function ledgerParts(id: string): string[] {
  return (
    LEDGER_ID_PATTERN.exec(id)
      ?.slice(1)
      .filter((part) => part !== undefined) ?? [id]
  );
}
