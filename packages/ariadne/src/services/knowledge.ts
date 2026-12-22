import { readFileSync } from "node:fs";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { rankBm25 } from "../domain/bm25";
import { type EntryFilter, filterEntries, NO_FILTER } from "../domain/entry-filter";
import { INSTRUCTION_IDS, slugify, uniqueId } from "../domain/ids";
import { KNOWLEDGE_KINDS, parseEntry, serialiseEntry } from "../domain/knowledge";
import { isLocalId } from "../domain/quote";
import { utf8ByteLength } from "../domain/tokens";
import type { AriConfig, KnowledgeEntry, KnowledgeKind, Task } from "../domain/types";
import { readEnum, readNonEmptyString, readWrittenGlobList, ValidationError, withValidation } from "../domain/validate";
import { type Clock, systemClock } from "./clock";
import {
  listLocalKnowledge,
  localDirectory,
  localIdFor,
  readLocalEntry,
  requireLocalBudget,
  rewriteLocalEntry,
  withLocalLock,
  writeLocalEntry,
} from "./local-knowledge";
import { type EntryGuard, entryTexts, withCommittable } from "./privacy-guard";
import { runGit } from "./repo";
import { withSleepLock } from "./sleep-ledger";
import {
  knowledgeIds,
  knowledgePath,
  listKnowledge,
  outsideAri,
  readActive,
  readConfig,
  stateDirectory,
  taskIds,
  withKnowledgeIdsLock,
  writeAtomically,
  writeKnowledgeEntry,
} from "./store";

export type EntryDraft = { kind: KnowledgeKind; scope: string[]; text: string };
export type EntryOrigin = { id: string; sources: string[]; supersedes: string[]; created: string };
export type KnowledgeListing = { entries: KnowledgeEntry[] };
export type KnowledgeMatch = { entry: KnowledgeEntry; score: number };
export type KnowledgeSearch = { query: string; matches: KnowledgeMatch[] };
export type KnowledgeView = { entry: KnowledgeEntry; uses: number };
export type ListOptions = { all?: boolean; filter?: EntryFilter; files?: readonly string[] };
export type ArchiveOptions = { force?: boolean; supersededBy?: string };
export type AddOptions = { clock?: Clock; sources?: readonly string[]; guard?: EntryGuard };
export type KnowledgeBudget = { maxBytes: number; hint: string };
export type CreateOptions = { guard?: EntryGuard; budget: KnowledgeBudget | null };

export const KNOWLEDGE_ARCHIVED = "KnowledgeArchived";

const KNOWLEDGE_OVER_BUDGET = "KnowledgeOverBudget";
const NOTE_HINT = "Shorten the text or fix the --kind and --scope values";
const PROTECTED_KINDS: readonly KnowledgeKind[] = ["constraint", "decision"];
const KNOWLEDGE_DIRECTORY = ".ari/knowledge/";
const INSTRUCTION_NAMED = "KnowledgeInstructionName";
const TASK_NOTE_HINT =
  "Keep the rule as a task note with 'ari note \"<text>\"' so a later sleep proposal can promote it, and ask a person to archive a constraint or decision or to raise knowledge.maxBytes in .ari/config.json";
const NO_TASK_HINT =
  "No task is active, so ask a person to archive a constraint or decision or to raise knowledge.maxBytes in .ari/config.json; inside a task, keep the rule as a task note with 'ari note \"<text>\"' so a later sleep proposal can promote it";
const UNGUARDED: EntryGuard = (write) => write();
const KNOWLEDGE_ID_WORDS = 6;
const ISO_DATE_LENGTH = 10;

const SCORE_DECIMALS = 4;
const NUL = "\0";
const LIST_SEPARATOR = ",";
const OPENERS: Readonly<Record<string, string>> = { "[": "]", "{": "}" };
const ESCAPE = "\\";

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
    scope: readWrittenGlobList(value.scope, `${path}.scope`),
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
  state: string,
  draft: EntryDraft,
  origin: Omit<EntryOrigin, "id">,
  options: CreateOptions,
): KnowledgeEntry {
  const guard = options.guard ?? UNGUARDED;
  return withKnowledgeIdsLock(state, () =>
    guard(() => {
      requireProtectedRoom(root, draft, options.budget);
      const taken = new Set(knowledgeIds(root));
      for (;;) {
        const entry = entryFrom(draft, { ...origin, id: allocateId(draft, taken) });
        try {
          writeKnowledgeEntry(root, entry);
          return entry;
        } catch (error) {
          if (!knowledgeIds(root).includes(entry.id)) throw error;
        }
      }
    }),
  );
}

export function archived(entry: KnowledgeEntry, supersededBy: string | null): KnowledgeEntry {
  return { ...entry, status: "archived", supersededBy };
}

export function isProtected(entry: Pick<KnowledgeEntry, "kind">): boolean {
  return PROTECTED_KINDS.includes(entry.kind);
}

export function protectedBytes(entries: readonly KnowledgeEntry[]): number {
  return protectedDraftBytes(entries.filter((entry) => entry.status === "active"));
}

export function keptBytes(entries: readonly KnowledgeEntry[]): number {
  return entries
    .filter((entry) => entry.status === "active" && (isProtected(entry) || !isChangeable(entry)))
    .reduce((sum, entry) => sum + utf8ByteLength(entry.text), 0);
}

export function protectedDraftBytes(drafts: readonly EntryDraft[]): number {
  return drafts.filter(isProtected).reduce((sum, draft) => sum + utf8ByteLength(draft.text), 0);
}

export function requireProtectedRoom(
  root: string,
  draft: EntryDraft,
  budget: KnowledgeBudget | null,
  retired: readonly string[] = [],
): void {
  if (budget === null || !isProtected(draft)) return;
  const entries = listKnowledge(root);
  const before = protectedBytes(entries);
  const kept = entries.filter((entry) => !retired.includes(entry.id));
  const total = protectedBytes(kept) + protectedDraftBytes([draft]);
  if (total <= budget.maxBytes || total <= before) return;
  throw new Exit(
    `Constraints and decisions would hold ${total} bytes of active text, over knowledge.maxBytes (${budget.maxBytes})`,
    budget.hint,
    FAILURE_EXIT_CODE,
    { tag: KNOWLEDGE_OVER_BUDGET },
  );
}

export function budgetFor(maxBytes: number, sources: readonly string[]): KnowledgeBudget {
  return { hint: sources.length > 0 ? TASK_NOTE_HINT : NO_TASK_HINT, maxBytes };
}

export function dateOf(at: string): string {
  return at.slice(0, ISO_DATE_LENGTH);
}

export function rewriteEntry(root: string, entry: KnowledgeEntry): void {
  requireChangeable(entry.id);
  writeAtomically(knowledgePath(root, entry.id), serialiseEntry(entry));
}

export function isChangeable(entry: KnowledgeEntry): boolean {
  return !INSTRUCTION_IDS.has(entry.id);
}

export function requireChangeable(id: string): void {
  if (!INSTRUCTION_IDS.has(id)) return;
  const file = `${KNOWLEDGE_DIRECTORY}${id}.md`;
  throw new Exit(
    `Knowledge entry "${id}" lives in ${file}, a name that agent CLIs load as instructions, so ari leaves the file as it is`,
    `Rename it to change it: 'git mv ${file} ${KNOWLEDGE_DIRECTORY}<new-id>.md', outside a task or in one whose scope lists ${file}`,
    FAILURE_EXIT_CODE,
    { tag: INSTRUCTION_NAMED },
  );
}

function usageCounts(tasks: readonly Task[]): Map<string, number> {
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

export function noteDraft(config: AriConfig, input: EntryDraft): EntryDraft {
  return withValidation("note", NOTE_HINT, () => readDraft(input, "note", config.knowledge.maxEntryBytes));
}

export function addKnowledge(root: string, state: string, input: EntryDraft, options: AddOptions = {}): KnowledgeEntry {
  const config = readConfig(root);
  const draft = noteDraft(config, input);
  const created = dateOf((options.clock ?? systemClock)());
  const origin = { created, sources: [...(options.sources ?? [])], supersedes: [] };
  const budget = budgetFor(config.knowledge.maxBytes, origin.sources);
  return createEntry(root, state, draft, origin, { budget, guard: options.guard });
}

export async function addGlobalNote(
  root: string,
  input: EntryDraft,
  options: AddOptions = {},
): Promise<KnowledgeEntry> {
  readConfig(root);
  const state = await stateDirectory(root);
  const guard = await withCommittable(root, entryTexts(input, "The entry", "The scope"));
  return addKnowledge(root, state, input, { ...options, guard, sources: activeSources(root, state) });
}

export async function addLocalNote(root: string, input: EntryDraft, options: AddOptions = {}): Promise<KnowledgeEntry> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const local = await localDirectory(root);
  const draft = noteDraft(config, input);
  const created = dateOf((options.clock ?? systemClock)());
  const sources = activeSources(root, state);
  return withLocalLock(local, () => {
    const entries = listLocalKnowledge(local);
    requireLocalBudget(entries, [draft.text], config.knowledge.maxBytes);
    const id = localIdFor(draft.text, new Set(entries.map((entry) => entry.id)));
    const entry = entryFrom(draft, { created, id, sources, supersedes: [] });
    writeLocalEntry(local, entry);
    return entry;
  });
}

export function activeSources(root: string, state: string): string[] {
  const active = readActive(state)?.task;
  return active !== undefined && taskIds(root).includes(active) ? [active] : [];
}

export function listEntries(root: string, local: string, options: ListOptions = {}): KnowledgeListing {
  readConfig(root);
  const entries = [...listKnowledge(root), ...listLocalKnowledge(local)].filter(
    (entry) => options.all === true || entry.status === "active",
  );
  return { entries: filterEntries(entries, options.filter ?? NO_FILTER, options.files ?? []) };
}

export function searchKnowledge(
  root: string,
  local: string,
  query: string,
  options: ListOptions = {},
): KnowledgeSearch {
  const { entries } = listEntries(root, local, options);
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

export function showKnowledge(root: string, local: string, id: string, tasks: readonly Task[]): KnowledgeView {
  return { entry: requireAnyEntry(root, local, id), uses: usageCounts(tasks).get(id) ?? 0 };
}

export async function archiveKnowledge(
  root: string,
  local: string,
  id: string,
  options: ArchiveOptions = {},
): Promise<KnowledgeEntry> {
  if (isLocalId(id)) {
    return withLocalLock(local, () => {
      const result = archivedEntry(requireAnyEntry(root, local, id), { force: options.force });
      rewriteLocalEntry(local, result);
      return result;
    });
  }
  readConfig(root);
  const state = await stateDirectory(root);
  return withSleepLock(state, () => {
    const result = archivedEntry(requireEntry(root, id), options);
    if (result.supersededBy !== null) requireSuccessor(root, result.supersededBy, id);
    rewriteEntry(root, result);
    return result;
  });
}

function archivedEntry(entry: KnowledgeEntry, options: ArchiveOptions): KnowledgeEntry {
  const { id } = entry;
  const successor = options.supersededBy ?? null;
  if (entry.status === "archived" && successor !== null) {
    throw new Exit(
      `Knowledge entry "${id}" is already archived`,
      `Run 'ari memory ${id} --unarchive' first, then archive it with --superseded-by`,
      FAILURE_EXIT_CODE,
      { tag: KNOWLEDGE_ARCHIVED },
    );
  }
  if (entry.status === "archived") {
    throw new Exit(`Knowledge entry "${id}" is already archived`, "Run 'ari memory' to see the active entries");
  }
  if (isProtected(entry) && options.force !== true) {
    throw new Exit(
      `Knowledge entry "${id}" is a ${entry.kind}; ${entry.kind} entries are archived only on purpose`,
      successor === null
        ? `Run 'ari memory ${id} --archive --force' if it no longer holds`
        : `Run 'ari memory ${id} --archive --force --superseded-by ${successor}' if it no longer holds`,
    );
  }
  return archived(entry, successor);
}

function requireSuccessor(root: string, id: string, replaced: string): void {
  const successor = requireChangeableEntry(root, id);
  if (successor.status === "active") return;
  const reached = activeSuccessor(root, successor);
  const holds = reached === replaced ? null : reached;
  throw new Exit(
    `Knowledge entry "${id}" is archived, so it cannot supersede "${replaced}"`,
    holds === null
      ? `Run 'ari memory ${id} --unarchive' first, or archive "${replaced}" without --superseded-by`
      : `It is superseded by "${holds}"; pass --superseded-by ${holds} to link the entry that holds now`,
    FAILURE_EXIT_CODE,
    { tag: KNOWLEDGE_ARCHIVED },
  );
}

export function activeSuccessor(root: string, entry: KnowledgeEntry): string | null {
  const ids = new Set(knowledgeIds(root));
  const seen = new Set([entry.id]);
  for (let next = entry.supersededBy; next !== null && ids.has(next) && !seen.has(next); ) {
    seen.add(next);
    const successor = readableEntry(root, next);
    if (successor?.status === "active") return successor.id;
    next = successor?.supersededBy ?? null;
  }
  return null;
}

function readableEntry(root: string, id: string): KnowledgeEntry | null {
  try {
    return storedEntry(root, id);
  } catch (error) {
    if (error instanceof Exit || errorCode(error) !== undefined) return null;
    throw error;
  }
}

export function requireAnyEntry(root: string, local: string, id: string): KnowledgeEntry {
  if (!isLocalId(id)) return requireEntry(root, id);
  readConfig(root);
  const entry = readLocalEntry(local, id);
  if (entry !== null) return entry;
  throw new Exit(`Knowledge entry "${id}" does not exist`, "Run 'ari memory --all' to see every entry");
}

export function requireEntry(root: string, id: string): KnowledgeEntry {
  requireListed(root, id);
  return storedEntry(root, id);
}

export function requireChangeableEntry(root: string, id: string): KnowledgeEntry {
  requireListed(root, id);
  requireChangeable(id);
  return storedEntry(root, id);
}

function requireListed(root: string, id: string): void {
  readConfig(root);
  if (knowledgeIds(root).includes(id)) return;
  throw new Exit(`Knowledge entry "${id}" does not exist`, "Run 'ari memory --all' to see every entry");
}

function storedEntry(root: string, id: string): KnowledgeEntry {
  return parseEntry(id, readFileSync(knowledgePath(root, id), "utf8"));
}

function roundScore(score: number): number {
  const factor = 10 ** SCORE_DECIMALS;
  return Math.round(score * factor) / factor;
}
