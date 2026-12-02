import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { rankBm25 } from "../domain/bm25";
import { matchesAny } from "../domain/glob";
import { slugify, uniqueId } from "../domain/ids";
import { KNOWLEDGE_KINDS, parseEntry, serialiseEntry } from "../domain/knowledge";
import { utf8ByteLength } from "../domain/tokens";
import type { KnowledgeEntry, KnowledgeKind, Task } from "../domain/types";
import { readEnum, readGlobList, readNonEmptyString, ValidationError, withValidation } from "../domain/validate";
import { runGit } from "./repo";
import {
  ARI_DIRECTORY,
  knowledgeIds,
  listKnowledge,
  outsideAri,
  readActive,
  readConfig,
  stateDirectory,
  taskIds,
  writeKnowledgeEntry,
} from "./store";
import type { Clock } from "./workflow";

export type EntryDraft = { kind: KnowledgeKind; scope: string[]; text: string };
export type EntryOrigin = { id: string; sources: string[]; supersedes: string[]; created: string };
export type KnowledgeListing = { entries: KnowledgeEntry[] };
export type KnowledgeMatch = { entry: KnowledgeEntry; score: number };
export type KnowledgeSearch = { query: string; matches: KnowledgeMatch[] };
export type KnowledgeView = { entry: KnowledgeEntry; uses: number };
export type ListOptions = { all?: boolean };
export type ArchiveOptions = { force?: boolean };
export type AddOptions = { clock?: Clock; sources?: readonly string[] };

export const PROTECTED_KINDS: readonly KnowledgeKind[] = ["constraint", "decision"];
export const KNOWLEDGE_ID_WORDS = 6;
export const ISO_DATE_LENGTH = 10;

const KNOWLEDGE_DIRECTORY = "knowledge";
const KNOWLEDGE_EXTENSION = ".md";
const SCORE_DECIMALS = 4;
const NUL = "\0";
const LIST_SEPARATOR = ",";
const OPENERS: Readonly<Record<string, string>> = { "[": "]", "{": "}" };
const ESCAPE = "\\";

const systemClock: Clock = () => new Date().toISOString();

export function readDraft(
  value: { kind: unknown; scope: unknown; text: unknown },
  path: string,
  limit: number,
): EntryDraft {
  const text = readNonEmptyString(value.text, `${path}.text`).trim();
  const size = utf8ByteLength(text);
  if (size > limit) {
    throw new ValidationError(`${path}.text is ${size} bytes, but a knowledge entry holds at most ${limit}`);
  }
  return {
    kind: readEnum(KNOWLEDGE_KINDS, value.kind, `${path}.kind`),
    scope: readGlobList(value.scope, `${path}.scope`),
    text,
  };
}

export function isKnowledgeKind(value: string): value is KnowledgeKind {
  return (KNOWLEDGE_KINDS as readonly string[]).includes(value);
}

export function entryFrom(draft: EntryDraft, origin: EntryOrigin): KnowledgeEntry {
  return {
    created: origin.created,
    id: origin.id,
    kind: draft.kind,
    scope: [...draft.scope],
    sources: [...origin.sources],
    status: "active",
    supersededBy: null,
    supersedes: [...origin.supersedes],
    text: draft.text,
  };
}

export function allocateId(draft: EntryDraft, taken: Set<string>): string {
  const slug = slugify(draft.text, KNOWLEDGE_ID_WORDS);
  const id = uniqueId(slug.length > 0 ? slug : draft.kind, taken);
  taken.add(id);
  return id;
}

export function createEntry(
  root: string,
  draft: EntryDraft,
  origin: Omit<EntryOrigin, "id">,
  taken: Set<string>,
): KnowledgeEntry {
  for (;;) {
    const entry = entryFrom(draft, { ...origin, id: allocateId(draft, taken) });
    try {
      writeKnowledgeEntry(root, entry);
      return entry;
    } catch (error) {
      if (!knowledgeIds(root).includes(entry.id)) throw error;
    }
  }
}

export function archived(entry: KnowledgeEntry, supersededBy: string | null): KnowledgeEntry {
  return { ...entry, status: "archived", supersededBy };
}

export function isProtected(entry: KnowledgeEntry): boolean {
  return PROTECTED_KINDS.includes(entry.kind);
}

export function dateOf(at: string): string {
  return at.slice(0, ISO_DATE_LENGTH);
}

export function rewriteEntry(root: string, entry: KnowledgeEntry): void {
  const path = entryPath(root, entry.id);
  const temporary = join(dirname(path), `.${basename(path)}.${process.pid}.${randomUUID()}.tmp`);
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(temporary, serialiseEntry(entry));
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
}

export function usageCounts(tasks: readonly Task[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const task of tasks) {
    if (task.record.status !== "done") continue;
    for (const id of task.record.knowledgeUsed) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export async function repositoryFiles(root: string): Promise<string[]> {
  const listed = await runGit(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return outsideAri([...new Set(listed.stdout.split(NUL).filter((path) => path.length > 0))]);
}

export function scopesOverlap(left: readonly string[], right: readonly string[], files: readonly string[]): boolean {
  if (left.length === 0 || right.length === 0) return true;
  const globsMeet = left.some((a) => right.some((b) => a === b || matchesAny(a, [b]) || matchesAny(b, [a])));
  return globsMeet || files.some((path) => matchesAny(path, left) && matchesAny(path, right));
}

export function splitGlobList(value: string): string[] {
  const globs: string[] = [];
  const closers: string[] = [];
  let current = "";
  for (let index = 0; index < value.length; index++) {
    const char = value[index] ?? "";
    if (char === ESCAPE) {
      current += value.slice(index, index + 2);
      index++;
      continue;
    }
    const closer = OPENERS[char];
    if (closer !== undefined) closers.push(closer);
    else if (char === closers.at(-1)) closers.pop();
    if (char === LIST_SEPARATOR && closers.length === 0) {
      globs.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  globs.push(current.trim());
  return globs.filter((glob) => glob.length > 0);
}

export function addKnowledge(root: string, input: EntryDraft, options: AddOptions = {}): KnowledgeEntry {
  const config = readConfig(root);
  const draft = withValidation("note", "Shorten the text or fix the --kind and --scope values", () =>
    readDraft(input, "note", config.knowledge.maxEntryBytes),
  );
  const created = dateOf((options.clock ?? systemClock)());
  const origin = { created, sources: [...(options.sources ?? [])], supersedes: [] };
  return createEntry(root, draft, origin, new Set(knowledgeIds(root)));
}

export async function addGlobalNote(
  root: string,
  input: EntryDraft,
  options: AddOptions = {},
): Promise<KnowledgeEntry> {
  readConfig(root);
  const active = readActive(await stateDirectory(root))?.task;
  const sources = active !== undefined && taskIds(root).includes(active) ? [active] : [];
  return addKnowledge(root, input, { ...options, sources });
}

export function listEntries(root: string, options: ListOptions = {}): KnowledgeListing {
  readConfig(root);
  const entries = listKnowledge(root).filter((entry) => options.all === true || entry.status === "active");
  return { entries };
}

export function searchKnowledge(root: string, query: string, options: ListOptions = {}): KnowledgeSearch {
  const { entries } = listEntries(root, options);
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const ranked = rankBm25(
    query,
    entries.map((entry) => ({ id: entry.id, text: entry.text })),
  );
  const matches = ranked.flatMap(({ id, score }) => {
    const entry = byId.get(id);
    return entry === undefined || score <= 0 ? [] : [{ entry, score: roundScore(score) }];
  });
  return { matches, query };
}

export function showKnowledge(root: string, id: string, tasks: readonly Task[]): KnowledgeView {
  return { entry: requireEntry(root, id), uses: usageCounts(tasks).get(id) ?? 0 };
}

export function archiveKnowledge(root: string, id: string, options: ArchiveOptions = {}): KnowledgeEntry {
  const entry = requireEntry(root, id);
  if (entry.status === "archived") {
    throw new Exit(`Knowledge entry "${id}" is already archived`, "Run 'ari knowledge list' to see the active entries");
  }
  if (isProtected(entry) && options.force !== true) {
    throw new Exit(
      `Knowledge entry "${id}" is a ${entry.kind}; ${entry.kind} entries are archived only on purpose`,
      `Run 'ari knowledge archive ${id} --force' if it no longer holds`,
    );
  }
  const result = archived(entry, null);
  rewriteEntry(root, result);
  return result;
}

export function requireEntry(root: string, id: string): KnowledgeEntry {
  readConfig(root);
  if (knowledgeIds(root).includes(id)) return parseEntry(id, readFileSync(entryPath(root, id), "utf8"));
  throw new Exit(`Knowledge entry "${id}" does not exist`, "Run 'ari knowledge list --all' to see every entry");
}

export function entryPath(root: string, id: string): string {
  return join(root, ARI_DIRECTORY, KNOWLEDGE_DIRECTORY, `${id}${KNOWLEDGE_EXTENSION}`);
}

function roundScore(score: number): number {
  const factor = 10 ** SCORE_DECIMALS;
  return Math.round(score * factor) / factor;
}
