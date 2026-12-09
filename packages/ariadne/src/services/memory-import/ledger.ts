import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit, errorMessage } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import { compareTimestampIds, ENTRY_EXTENSION, nextTimestampId, timestampedFiles } from "../ledger-files";
import { makePrivateDirectory } from "../local-knowledge";
import { PRIVATE_FILE_MODE, writeExclusively } from "../store";
import {
  IMPORT_LEDGER_VERSION,
  type ImportEntry,
  type ImportLedgerEntry,
  type ImportUndoEntry,
  parseImportEntry,
} from "./ledger-schema";

export type ImportBody = Omit<ImportEntry, "version" | "id" | "at"> | Omit<ImportUndoEntry, "version" | "id" | "at">;

export const LEDGER_HINT = "Restore the file from a backup, or delete it to forget that import";

const IMPORTS_DIRECTORY = "imports";

export function importsDirectory(local: string): string {
  return join(local, IMPORTS_DIRECTORY);
}

export function importLedgerFiles(local: string): string[] {
  return timestampedFiles(importsDirectory(local));
}

export function readImportLedger(local: string): ImportLedgerEntry[] {
  const directory = importsDirectory(local);
  return importLedgerFiles(local)
    .map((name) => readEntryFile(join(directory, name), name))
    .sort((left, right) => compareTimestampIds(left.id, right.id));
}

export function liveImports(entries: readonly ImportLedgerEntry[]): ImportEntry[] {
  const undone = undoneImports(entries);
  return entries.filter((entry): entry is ImportEntry => entry.kind === "import" && !undone.has(entry.id));
}

export function undoneImports(entries: readonly ImportLedgerEntry[]): Map<string, string> {
  const undone = new Map<string, string>();
  for (const entry of entries) if (entry.kind === "undo") undone.set(entry.undoes, entry.id);
  return undone;
}

export function nextImportId(local: string, at: string): string {
  return nextTimestampId(at, (candidate) => existsSync(ledgerPath(local, candidate)));
}

export function writeImportEntry(local: string, at: string, body: ImportBody): ImportLedgerEntry {
  makePrivateDirectory(importsDirectory(local));
  const id = nextImportId(local, at);
  const entry = { ...body, at, id, version: IMPORT_LEDGER_VERSION } as ImportLedgerEntry;
  writeExclusively(
    ledgerPath(local, id),
    stableStringify(entry),
    () => new Error(`The import ledger entry ${id} already exists`),
    PRIVATE_FILE_MODE,
  );
  return entry;
}

function ledgerPath(local: string, id: string): string {
  return join(importsDirectory(local), `${id}${ENTRY_EXTENSION}`);
}

function readEntryFile(path: string, name: string): ImportLedgerEntry {
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new Exit(`The import ledger entry ${path} is not valid JSON (${errorMessage(error)})`, LEDGER_HINT);
  }
  const entry = parseImportEntry(value, path, LEDGER_HINT);
  if (`${entry.id}${ENTRY_EXTENSION}` === name) return entry;
  throw new Exit(`The import ledger entry ${path} declares the id "${entry.id}"`, LEDGER_HINT);
}
