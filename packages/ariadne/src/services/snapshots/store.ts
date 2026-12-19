import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import {
  compareTimestampIds,
  ENTRY_EXTENSION,
  isTimestampId,
  nextTimestampId,
  timestampedFiles,
} from "../ledger-files";
import { PRIVATE_FILE_MODE, restrictDirectory } from "../private-files";
import { withLock } from "../record-lock";
import { writeExclusively } from "../store";
import { parseSnapshotEntry } from "./schema";
import {
  SNAPSHOT_VERSION,
  type SnapshotBody,
  type SnapshotEntry,
  type SnapshotHistory,
  type UnreadableSnapshot,
} from "./types";

const SNAPSHOT_DIRECTORY = "snapshots";
const LOCK_FILE = join("locks", "snapshots.lock");
const LOCK_SUBJECT = "the snapshots";
const ENTRY_HINT = "Restore the file from a backup, or delete it to drop that entry from the snapshot history";

export function snapshotDirectory(state: string): string {
  return join(state, SNAPSHOT_DIRECTORY);
}

export function withSnapshotLock<T>(state: string, use: () => T): T {
  return withLock(join(state, LOCK_FILE), LOCK_SUBJECT, use);
}

export function writeSnapshotEntry(state: string, at: string, body: SnapshotBody): SnapshotEntry {
  restrictDirectory(snapshotDirectory(state));
  const id = nextTimestampId(at, (candidate) => existsSync(entryPath(state, candidate)));
  const entry: SnapshotEntry = { ...body, at, id, version: SNAPSHOT_VERSION };
  writeExclusively(
    entryPath(state, id),
    stableStringify(entry),
    () => new Error(`The snapshot entry ${id} already exists`),
    PRIVATE_FILE_MODE,
  );
  return entry;
}

export function readSnapshots(state: string): SnapshotHistory {
  const entries: SnapshotEntry[] = [];
  const unreadable: UnreadableSnapshot[] = [];
  for (const name of timestampedFiles(snapshotDirectory(state))) {
    const id = name.slice(0, -ENTRY_EXTENSION.length);
    try {
      entries.push(readEntryFile(state, id));
    } catch (error) {
      unreadable.push({ id, problem: problemOf(error) });
    }
  }
  return {
    entries: entries.sort((left, right) => compareTimestampIds(left.id, right.id)),
    unreadable: unreadable.sort((left, right) => compareTimestampIds(left.id, right.id)),
  };
}

export function readSnapshot(state: string, id: string): SnapshotEntry {
  if (isTimestampId(id) && existsSync(entryPath(state, id))) return readEntryFile(state, id);
  const known = readSnapshots(state);
  const ids = [...known.entries.map((entry) => entry.id), ...known.unreadable.map((entry) => entry.id)];
  throw new Exit(
    `The snapshot history has no entry "${id}"`,
    ids.length === 0 ? "Run 'ari memory --snapshot' to save the first one" : `Known entries: ${ids.join(", ")}`,
  );
}

export function removeSnapshots(state: string, ids: readonly string[]): void {
  for (const id of ids) rmSync(entryPath(state, id), { force: true });
}

export function entryPath(state: string, id: string): string {
  return join(snapshotDirectory(state), `${id}${ENTRY_EXTENSION}`);
}

function readEntryFile(state: string, id: string): SnapshotEntry {
  const path = entryPath(state, id);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`The snapshot entry ${path} cannot be read (${reason})`, ENTRY_HINT);
  }
  const entry = parseSnapshotEntry(value, path, ENTRY_HINT);
  if (entry.id === id) return entry;
  throw new Exit(`The snapshot entry ${path} declares the id "${entry.id}"`, ENTRY_HINT);
}

function problemOf(error: unknown): string {
  if (error instanceof Exit) return error.message;
  return error instanceof Error ? error.message : String(error);
}
