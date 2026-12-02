import { randomUUID } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { DEFAULT_CONFIG, parseConfig } from "../domain/config";
import { parseContract } from "../domain/contract";
import { stableStringify } from "../domain/json";
import { parseEntry, serialiseEntry } from "../domain/knowledge";
import type { InvalidTask } from "../domain/next";
import { parsePack } from "../domain/packs";
import { isUntouched } from "../domain/record";
import type { ActivePointer, AriConfig, JournalEvent, KnowledgeEntry, Pack, Task, TaskRecord } from "../domain/types";
import { readObject, readString, ValidationError, withValidation } from "../domain/validate";
import { withRecordLock } from "./record-lock";
import { parseJournalEvent, parseRecord } from "./record-schema";
import { gitPath } from "./repo";

export type StoredTask = { task: Task; contractText: string };
export type TaskListing = { tasks: Task[]; invalid: InvalidTask[] };

export const ARI_DIRECTORY = ".ari";
export const RECORD_GLOB = ".ari/tasks/*.json";
export const CONTRACT_GLOB = ".ari/tasks/*.md";
export const CONFIG_PATH = ".ari/config.json";
export const CONTEXT_IDS_KEY = "ids";

const ARI_PREFIX = `${ARI_DIRECTORY}/`;
const TASKS_DIRECTORY = "tasks";
const KNOWLEDGE_DIRECTORY = "knowledge";
const PACKS_DIRECTORY = "packs";
const STATE_DIRECTORY = "ari";
const ACTIVE_FILE = "active.json";
const JOURNAL_DIRECTORY = "journal";
const CONTRACT_EXTENSION = ".md";
const RECORD_EXTENSION = ".json";
const KNOWLEDGE_EXTENSION = ".md";
const PACK_EXTENSION = ".yaml";
const JOURNAL_EXTENSION = ".jsonl";
const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LINE_BREAK = "\n";
const TEMPORARY_PREFIX = ".ari-";
const TEMPORARY_EXTENSION = ".tmp";
const NOT_FOUND = "ENOENT";
const ALREADY_EXISTS = "EEXIST";
const LINK_UNSUPPORTED = new Set(["EPERM", "ENOTSUP", "ENOSYS", "EXDEV"]);
const LOCK_DIRECTORY = "locks";
const LOCK_EXTENSION = ".lock";

export function isAriPath(path: string): boolean {
  return path === ARI_DIRECTORY || path.startsWith(ARI_PREFIX);
}

export function outsideAri(paths: readonly string[]): string[] {
  return paths.filter((path) => !isAriPath(path));
}

export function requireInitialised(root: string): void {
  if (existsSync(join(root, ARI_DIRECTORY))) return;
  throw new Exit("Ariadne is not initialised in this repository", "Run 'ari init'");
}

export function initialiseStore(root: string): boolean {
  const path = join(root, CONFIG_PATH);
  if (existsSync(path)) return false;
  writeAtomically(path, defaultConfigText());
  return true;
}

export function defaultConfigText(): string {
  return stableStringify(DEFAULT_CONFIG);
}

export function readConfig(root: string): AriConfig {
  requireInitialised(root);
  const path = join(root, CONFIG_PATH);
  if (!existsSync(path)) return parseConfig({});
  return parseConfig(readJson(path, CONFIG_PATH, "Fix the JSON syntax of .ari/config.json"));
}

export function isTaskId(id: string): boolean {
  return ID_PATTERN.test(id);
}

export function requireTaskId(id: string): string {
  if (isTaskId(id)) return id;
  throw new Exit(`"${id}" is not a task id`, "Task ids are lower-case words joined by hyphens; run 'ari list'");
}

export function contractFile(id: string): string {
  return `${ARI_DIRECTORY}/${TASKS_DIRECTORY}/${requireTaskId(id)}${CONTRACT_EXTENSION}`;
}

export function recordFile(id: string): string {
  return `${ARI_DIRECTORY}/${TASKS_DIRECTORY}/${requireTaskId(id)}${RECORD_EXTENSION}`;
}

export function packFile(name: string): string {
  return `${ARI_DIRECTORY}/${PACKS_DIRECTORY}/${name}${PACK_EXTENSION}`;
}

export function taskIds(root: string): string[] {
  requireInitialised(root);
  return idsWithExtension(join(root, ARI_DIRECTORY, TASKS_DIRECTORY), CONTRACT_EXTENSION);
}

export function recordIds(root: string): string[] {
  requireInitialised(root);
  return idsWithExtension(join(root, ARI_DIRECTORY, TASKS_DIRECTORY), RECORD_EXTENSION);
}

export function readTask(root: string, id: string, config: AriConfig): StoredTask {
  requireInitialised(root);
  const contractPath = join(root, contractFile(id));
  if (!existsSync(contractPath)) {
    throw new Exit(`Task "${id}" does not exist`, "Run 'ari list' to see the tasks of this repository");
  }
  const contractText = readFileSync(contractPath, "utf8");
  return { contractText, task: { contract: parseContract(id, contractText, config), record: readRecord(root, id) } };
}

export function listTasks(root: string, config: AriConfig): TaskListing {
  const listing: TaskListing = { invalid: [], tasks: [] };
  for (const id of taskIds(root)) {
    try {
      listing.tasks.push(readTask(root, id, config).task);
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      listing.invalid.push({ hint: error.hint ?? "", id, problem: error.message });
    }
  }
  return listing;
}

export function createTaskFiles(root: string, state: string, record: TaskRecord, contractText: string): void {
  const { id } = record;
  const file = contractFile(id);
  const exists = (): Exit => new Exit(`Task "${id}" already exists at ${file}`, "Run 'ari list'");
  withRecordLock(lockPath(state, id), id, () => {
    if (existsSync(join(root, file)) || !isReusableRecord(root, id)) throw exists();
    writeRecord(root, record);
    writeExclusively(join(root, file), contractText, exists);
  });
}

export function takenTaskIds(root: string): string[] {
  const contracts = taskIds(root);
  return [...contracts, ...recordIds(root).filter((id) => !contracts.includes(id) && !isReusableRecord(root, id))];
}

export function writeRecord(root: string, record: TaskRecord): void {
  writeAtomically(join(root, recordFile(record.id)), stableStringify(record));
}

export function updateRecord(
  root: string,
  state: string,
  id: string,
  change: (record: TaskRecord) => TaskRecord,
): TaskRecord {
  return withRecordLock(lockPath(state, id), id, () => {
    const record = change(readRecord(root, id));
    writeRecord(root, record);
    return record;
  });
}

export function listProjectPacks(root: string): Pack[] {
  requireInitialised(root);
  const directory = join(root, ARI_DIRECTORY, PACKS_DIRECTORY);
  return idsWithExtension(directory, PACK_EXTENSION).map((name) => {
    const file = packFile(name);
    const pack = parsePack(readFileSync(join(root, file), "utf8"), file);
    if (pack.name === name) return pack;
    throw new Exit(
      `${file} declares the pack "${pack.name}"`,
      `Rename the file to ${pack.name}${PACK_EXTENSION} or fix its name`,
    );
  });
}

export function knowledgeIds(root: string): string[] {
  requireInitialised(root);
  return idsWithExtension(join(root, ARI_DIRECTORY, KNOWLEDGE_DIRECTORY), KNOWLEDGE_EXTENSION);
}

export function listKnowledge(root: string): KnowledgeEntry[] {
  return knowledgeIds(root).map((id) => parseEntry(id, readFileSync(knowledgePath(root, id), "utf8")));
}

export function writeKnowledgeEntry(root: string, entry: KnowledgeEntry): void {
  if (!ID_PATTERN.test(entry.id)) throw new Error(`Knowledge entry id "${entry.id}" is not a slug`);
  const path = knowledgePath(root, entry.id);
  writeExclusively(path, serialiseEntry(entry), () => new Error(`Knowledge entry ${path} already exists`));
}

export async function stateDirectory(root: string): Promise<string> {
  return gitPath(root, STATE_DIRECTORY);
}

export function readActive(state: string): ActivePointer | null {
  const path = join(state, ACTIVE_FILE);
  if (!existsSync(path)) return null;
  const hint = `Delete ${path}, then run 'ari next', which offers to adopt the task again`;
  const value = readJson(path, path, hint);
  return withValidation("active task pointer", hint, () => {
    const raw = readObject(value, "pointer", ["since", "task"]);
    return { since: readString(raw.since, "since"), task: readString(raw.task, "task") };
  });
}

export function writeActive(state: string, pointer: ActivePointer): void {
  writeAtomically(join(state, ACTIVE_FILE), stableStringify(pointer));
}

export function clearActive(state: string): void {
  rmSync(join(state, ACTIVE_FILE), { force: true });
}

export function appendJournal(state: string, event: JournalEvent): void {
  const path = journalPath(state, event.task);
  mkdirSync(dirname(path), { recursive: true });
  const line = JSON.stringify(JSON.parse(stableStringify(event)));
  appendFileSync(path, `${line}${LINE_BREAK}`);
}

export function removeJournal(state: string, id: string): void {
  rmSync(journalPath(state, id), { force: true });
}

export function readJournal(state: string, id: string): JournalEvent[] {
  const path = journalPath(state, id);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split(LINE_BREAK)
    .flatMap((line) => {
      if (line.trim().length === 0) return [];
      const event = journalLine(line);
      return event === null || event.task !== id ? [] : [event];
    });
}

function journalLine(line: string): JournalEvent | null {
  try {
    return parseJournalEvent(JSON.parse(line));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof ValidationError) return null;
    throw error;
  }
}

function journalPath(state: string, id: string): string {
  return join(state, JOURNAL_DIRECTORY, `${requireTaskId(id)}${JOURNAL_EXTENSION}`);
}

export function readRecord(root: string, id: string): TaskRecord {
  const file = recordFile(id);
  const path = join(root, file);
  if (!existsSync(path)) {
    throw new Exit(
      `Task "${id}" has a contract but no record at ${file}`,
      `Restore ${file} from git; only ari writes it`,
    );
  }
  return parseRecord(id, readJson(path, file, `Restore ${file} from git; only ari writes it`));
}

function isReusableRecord(root: string, id: string): boolean {
  if (!existsSync(join(root, recordFile(id)))) return true;
  try {
    return isUntouched(readRecord(root, id));
  } catch (error) {
    if (error instanceof Exit) return false;
    throw error;
  }
}

function lockPath(state: string, id: string): string {
  return join(state, LOCK_DIRECTORY, `${requireTaskId(id)}${LOCK_EXTENSION}`);
}

function knowledgePath(root: string, id: string): string {
  return join(root, ARI_DIRECTORY, KNOWLEDGE_DIRECTORY, `${id}${KNOWLEDGE_EXTENSION}`);
}

function readJson(path: string, label: string, hint: string): unknown {
  const text = readFileSync(path, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`${label} is not valid JSON (${reason})`, hint);
  }
}

function idsWithExtension(directory: string, extension: string): string[] {
  const names = listDirectory(directory);
  return names
    .filter((name) => name.endsWith(extension))
    .map((name) => basename(name, extension))
    .filter((id) => ID_PATTERN.test(id))
    .sort(compareStrings);
}

function listDirectory(directory: string): string[] {
  try {
    return readdirSync(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === NOT_FOUND) return [];
    throw error;
  }
}

export function writeAtomically(path: string, text: string | Uint8Array): void {
  const temporary = temporaryFile(path);
  try {
    writeFileSync(temporary, text);
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export function writeExclusively(path: string, text: string | Uint8Array, exists: () => Error): void {
  const temporary = temporaryFile(path);
  try {
    writeFileSync(temporary, text);
    publishExclusively(temporary, path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === ALREADY_EXISTS) throw exists();
    throw error;
  } finally {
    rmSync(temporary, { force: true });
  }
}

function publishExclusively(temporary: string, path: string): void {
  try {
    linkSync(temporary, path);
  } catch (error) {
    if (!LINK_UNSUPPORTED.has((error as NodeJS.ErrnoException).code ?? "")) throw error;
    if (existsSync(path)) throw Object.assign(new Error(`${path} already exists`), { code: ALREADY_EXISTS });
    renameSync(temporary, path);
  }
}

function temporaryFile(path: string): string {
  const directory = dirname(path);
  mkdirSync(directory, { recursive: true });
  return join(directory, `${TEMPORARY_PREFIX}${randomUUID()}${TEMPORARY_EXTENSION}`);
}
