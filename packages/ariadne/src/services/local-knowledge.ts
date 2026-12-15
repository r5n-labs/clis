import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit, writeFileAtomically } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { normaliseLineEndings } from "../domain/front-matter";
import { sha256Hex } from "../domain/hash";
import { uniqueId } from "../domain/ids";
import { parseEntry, serialiseEntry } from "../domain/knowledge";
import { isLocalId, LOCAL_ID_PREFIX } from "../domain/quote";
import { utf8ByteLength } from "../domain/tokens";
import type { KnowledgeEntry } from "../domain/types";
import { withLock } from "./record-lock";
import { commonDirectory } from "./repo";
import { PRIVATE_DIRECTORY_MODE, PRIVATE_FILE_MODE, STATE_DIRECTORY, writeExclusively } from "./store";

const LOCAL_DIRECTORY = "local";
const KNOWLEDGE_DIRECTORY = "knowledge";
const LOCK_DIRECTORY = "locks";
const LOCAL_LOCK = "local.lock";
const IMPORT_LOCK = "import.lock";
const ENTRY_EXTENSION = ".md";
const ID_HEX_LENGTH = 12;
const FILE_PATTERN = /^[0-9a-f]{12}(?:-\d+)?\.md$/;
const FRONT_MATTER_DELIMITER = "---";
const LINE_BREAK = "\n";

export type UnreadableLocal = { id: string; path: string; problem: string; text: string };
export type LocalReading = { entries: KnowledgeEntry[]; unreadable: UnreadableLocal[] };

export const LOCAL_BUDGET_HINT = "Archive local entries with 'ari memory <id> --archive'";

export function localFixHint(path: string): string {
  return `Fix or delete ${path}; local entries are not in git`;
}

export async function localDirectory(root: string): Promise<string> {
  return localDirectoryIn(await commonDirectory(root));
}

export function localDirectoryIn(common: string): string {
  return join(common, STATE_DIRECTORY, LOCAL_DIRECTORY);
}

export function localKnowledgeDirectory(local: string): string {
  return join(local, KNOWLEDGE_DIRECTORY);
}

export function localPath(local: string, id: string): string {
  return join(localKnowledgeDirectory(local), `${id.slice(LOCAL_ID_PREFIX.length)}${ENTRY_EXTENSION}`);
}

export function localFileNames(local: string): string[] {
  const directory = localKnowledgeDirectory(local);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => FILE_PATTERN.test(name))
    .sort(compareStrings);
}

export function localIds(local: string): string[] {
  return localFileNames(local).map((name) => `${LOCAL_ID_PREFIX}${name.slice(0, -ENTRY_EXTENSION.length)}`);
}

export function listLocalKnowledge(local: string): KnowledgeEntry[] {
  return localIds(local).map((id) => readLocalFile(local, id));
}

export function readLocalKnowledgeLeniently(local: string): LocalReading {
  const reading: LocalReading = { entries: [], unreadable: [] };
  for (const id of localIds(local)) {
    const path = localPath(local, id);
    const text = readFileSync(path, "utf8");
    try {
      reading.entries.push(parseEntry(id, text, localFixHint(path)));
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      reading.unreadable.push({ id, path, problem: error.message, text: bodyOf(text) });
    }
  }
  return reading;
}

function bodyOf(text: string): string {
  const lines = normaliseLineEndings(text).split(LINE_BREAK);
  if (lines[0]?.trimEnd() !== FRONT_MATTER_DELIMITER) return text;
  const end = lines.findIndex((line, index) => index > 0 && line.trimEnd() === FRONT_MATTER_DELIMITER);
  return end < 0 ? text : lines.slice(end + 1).join(LINE_BREAK);
}

export function readLocalEntry(local: string, id: string): KnowledgeEntry | null {
  if (!isLocalId(id) || !localIds(local).includes(id)) return null;
  return readLocalFile(local, id);
}

function readLocalFile(local: string, id: string): KnowledgeEntry {
  const path = localPath(local, id);
  return parseEntry(id, readFileSync(path, "utf8"), localFixHint(path));
}

export function localIdFor(text: string, taken: Set<string>): string {
  const id = uniqueId(`${LOCAL_ID_PREFIX}${sha256Hex(text.trim()).slice(0, ID_HEX_LENGTH)}`, taken);
  taken.add(id);
  return id;
}

export function writeLocalEntry(local: string, entry: KnowledgeEntry): void {
  const path = localPath(local, entry.id);
  makePrivateDirectory(localKnowledgeDirectory(local));
  writeExclusively(
    path,
    serialiseEntry(entry),
    () => new Error(`Local knowledge entry ${path} already exists`),
    PRIVATE_FILE_MODE,
  );
}

export function rewriteLocalEntry(local: string, entry: KnowledgeEntry): void {
  makePrivateDirectory(localKnowledgeDirectory(local));
  writeFileAtomically(localPath(local, entry.id), serialiseEntry(entry), { mode: PRIVATE_FILE_MODE });
}

export function makePrivateDirectory(directory: string): void {
  mkdirSync(directory, { mode: PRIVATE_DIRECTORY_MODE, recursive: true });
}

export function withLocalLock<T>(local: string, use: () => T): T {
  makePrivateDirectory(join(local, LOCK_DIRECTORY));
  return withLock(join(local, LOCK_DIRECTORY, LOCAL_LOCK), "the local knowledge", use);
}

export function withImportLock<T>(local: string, use: () => T): T {
  makePrivateDirectory(join(local, LOCK_DIRECTORY));
  return withLock(join(local, LOCK_DIRECTORY, IMPORT_LOCK), "the memory import", use);
}

export function activeTextBytes(entries: readonly KnowledgeEntry[]): number {
  return entries
    .filter((entry) => entry.status === "active")
    .reduce((sum, entry) => sum + utf8ByteLength(entry.text), 0);
}

export function requireLocalBudget(
  entries: readonly KnowledgeEntry[],
  texts: readonly string[],
  maxBytes: number,
): void {
  const after = activeTextBytes(entries) + texts.reduce((sum, text) => sum + utf8ByteLength(text), 0);
  if (after <= maxBytes) return;
  throw new Exit(
    `The local knowledge would hold ${after} bytes of active text, over knowledge.maxBytes (${maxBytes})`,
    LOCAL_BUDGET_HINT,
  );
}
