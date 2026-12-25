import { compareStrings } from "../domain/compare";
import { sameScope } from "../domain/entry-differences";
import { normaliseText } from "../domain/knowledge";
import { withJournalStats, withKnowledgeUsed } from "../domain/record";
import { utf8ByteLength } from "../domain/tokens";
import type { AriConfig, JournalEvent, KnowledgeEntry, KnowledgeKind, Task, TaskRecord } from "../domain/types";
import { type Clock, systemClock } from "./clock";
import { journalBatches, journalTail } from "./journal";
import { archived, dateOf, isChangeable, isProtected, keptBytes, protectedBytes, repositoryFiles } from "./knowledge";
import { candidatesOf, type SleepCandidates } from "./sleep-candidates";
import {
  commitRetirements,
  type EntryChange,
  entryChanges,
  plannedRetirements,
  type Retirement,
} from "./sleep-changes";
import { type SleepFacts, sleepDue } from "./sleep-due";
import { carryOutLogged, pruneLedger, withSleepLock, withWarnings, writeLedger } from "./sleep-ledger";
import type { ArchiveReason, PrunedJournal } from "./sleep-ledger-types";
import { builtContextPack, creditedUses, doneTasks } from "./sleep-usage";
import {
  contextIds,
  listKnowledge,
  readConfig,
  removeJournal,
  stateDirectory,
  listTasks as storedTasks,
  updateRecord,
} from "./store";

export type ArchivedEntry = { id: string; reason: ArchiveReason; supersededBy: string | null };
export type SleepOptions = { clock?: Clock };
export type SleepReport = {
  pruned: PrunedJournal[];
  archived: ArchivedEntry[];
  activeBytes: number;
  maxBytes: number;
  protectedBytes?: number;
  candidates: SleepCandidates;
  ledger: string | null;
  warnings?: string[];
};
export type SleepPreview = Omit<SleepReport, "ledger" | "warnings"> & { dryRun: true; changes: EntryChange[] };
export type FactsOptions = { candidates?: boolean };

type Pass = Omit<SleepReport, "ledger" | "warnings"> & { retirements: Retirement[] };
type Budgeted = { archived: ArchivedEntry[]; protectedBytes: number | null };

const DECAYING_KINDS: readonly KnowledgeKind[] = ["fact", "pattern", "gotcha"];

export async function sleep(root: string, options: SleepOptions = {}): Promise<SleepReport> {
  const config = readConfig(root);
  const [state, files] = await Promise.all([stateDirectory(root), repositoryFiles(root)]);
  const at = (options.clock ?? systemClock)();
  return withSleepLock(state, () => {
    const { retirements, ...report } = runPass(root, state, config, files);
    if (report.pruned.length === 0 && report.archived.length === 0) return { ...report, ledger: null };
    const entry = writeLedger(state, at, {
      archived: plannedRetirements(root, retirements),
      created: [],
      forced: false,
      kind: "pass",
      promoted: [],
      proposal: null,
      pruned: report.pruned,
      reason: null,
    });
    carryOutLogged(entry, () => {
      for (const { task } of report.pruned) pruneJournal(root, state, task);
      commitRetirements(root, retirements);
    });
    return withWarnings<SleepReport>({ ...report, ledger: entry.id }, pruneLedger(state, entry.id));
  });
}

export async function previewSleep(root: string): Promise<SleepPreview> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const files = await repositoryFiles(root);
  const { retirements, ...report } = runPass(root, state, config, files);
  return { ...report, changes: entryChanges(root, retirements, []), dryRun: true };
}

export async function readSleepFacts(root: string, options: FactsOptions = {}): Promise<SleepFacts> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const { tasks } = storedTasks(root, config);
  const entries = knowledgeEntries(root);
  const active = activeEntries(entries);
  const candidates =
    options.candidates === false
      ? { clusters: [], decisions: [], notes: [] }
      : candidatesOf(active.filter(isChangeable), tasks, await repositoryFiles(root), config);
  return {
    activeBytes: totalBytes(active),
    clusters: candidates.clusters.length,
    decisions: candidates.decisions.length,
    journaled: tasks
      .filter((task) => hasJournal(state, task))
      .map((task) => task.contract.id)
      .sort(compareStrings),
    maxBytes: config.knowledge.maxBytes,
    notes: candidates.notes.length,
    stale: staleEntries(new Map(entries), consolidateJournals(state, tasks).tasks, config),
  };
}

function staleEntries(entries: Map<string, KnowledgeEntry>, tasks: readonly Task[], config: AriConfig): number {
  return deduplicate(entries).length + decay(entries, tasks, config).length;
}

export async function sleepWhenPending(root: string): Promise<SleepReport | null> {
  const due = sleepDue(await readSleepFacts(root, { candidates: false }));
  return due.due ? sleep(root) : null;
}

function runPass(root: string, state: string, config: AriConfig, files: readonly string[]): Pass {
  const { tasks: listed } = storedTasks(root, config);
  const { pruned, tasks } = consolidateJournals(state, listed);
  const entries = knowledgeEntries(root);
  const duplicates = deduplicate(entries);
  const decayed = decay(entries, tasks, config);
  const budget = enforceBudget(entries, tasks, config);
  const archivedEntries = [...duplicates, ...decayed, ...budget.archived];
  const retirements = archivedEntries.flatMap(({ id, reason }) => {
    const after = entries.get(id);
    return after === undefined ? [] : [{ after, reason }];
  });
  const active = activeEntries(entries);
  return {
    activeBytes: totalBytes(active),
    archived: archivedEntries,
    candidates: candidatesOf(active.filter(isChangeable), tasks, files, config),
    maxBytes: config.knowledge.maxBytes,
    pruned,
    ...(budget.protectedBytes === null ? {} : { protectedBytes: budget.protectedBytes }),
    retirements,
  };
}

function consolidateJournals(state: string, listed: readonly Task[]): { tasks: Task[]; pruned: PrunedJournal[] } {
  const pruned: PrunedJournal[] = [];
  const tasks = listed.map((task) => {
    const { id } = task.contract;
    if (!hasJournal(state, task)) return task;
    const folded = foldJournal(task.record, state, id);
    pruned.push({ events: folded.events, task: id });
    return { contract: task.contract, record: folded.record };
  });
  return { pruned, tasks };
}

function pruneJournal(root: string, state: string, id: string): void {
  updateRecord(root, state, id, (record) => foldJournal(record, state, id).record);
  removeJournal(state, id);
}

function hasJournal(state: string, task: Task): boolean {
  return task.record.status === "done" && journalTail(state, task.contract.id, 1).length > 0;
}

function foldJournal(record: TaskRecord, state: string, id: string): { record: TaskRecord; events: number } {
  const journal = [...journalBatches(state, id)].flat();
  return { events: journal.length, record: consolidated(record, journal) };
}

function consolidated(record: TaskRecord, journal: readonly JournalEvent[]): TaskRecord {
  return withJournalStats(withKnowledgeUsed(record, contextIds(journal)), journal);
}

function knowledgeEntries(root: string): Map<string, KnowledgeEntry> {
  return new Map(listKnowledge(root).map((entry) => [entry.id, entry]));
}

function activeEntries(entries: ReadonlyMap<string, KnowledgeEntry>): KnowledgeEntry[] {
  return [...entries.values()].filter((entry) => entry.status === "active").sort((a, b) => compareStrings(a.id, b.id));
}

function retirable(entries: ReadonlyMap<string, KnowledgeEntry>): KnowledgeEntry[] {
  return activeEntries(entries).filter(isChangeable);
}

function totalBytes(entries: readonly KnowledgeEntry[]): number {
  return entries.reduce((sum, entry) => sum + utf8ByteLength(entry.text), 0);
}

function byAge(left: KnowledgeEntry, right: KnowledgeEntry): number {
  return compareStrings(left.created, right.created) || compareStrings(left.id, right.id);
}

function deduplicate(entries: Map<string, KnowledgeEntry>): ArchivedEntry[] {
  const kept: KnowledgeEntry[] = [];
  const result: ArchivedEntry[] = [];
  for (const entry of retirable(entries)
    .filter((candidate) => !isProtected(candidate))
    .sort(byAge)) {
    const original = kept.find((candidate) => isExactDuplicate(candidate, entry));
    if (original === undefined) {
      kept.push(entry);
      continue;
    }
    entries.set(entry.id, archived(entry, original.id));
    result.push({ id: entry.id, reason: "duplicate", supersededBy: original.id });
  }
  return result;
}

function isExactDuplicate(original: KnowledgeEntry, entry: KnowledgeEntry): boolean {
  return (
    original.kind === entry.kind &&
    normaliseText(original.text) === normaliseText(entry.text) &&
    sameScope(original.scope, entry.scope)
  );
}

function decay(entries: Map<string, KnowledgeEntry>, tasks: readonly Task[], config: AriConfig): ArchivedEntry[] {
  const window = doneTasks(tasks).filter(builtContextPack).slice(0, config.knowledge.decayAfterTasks);
  if (window.length < config.knowledge.decayAfterTasks) return [];
  const used = new Set(window.flatMap((task) => creditedUses(task, entries)));
  const oldest = window.map((task) => dateOf(task.record.history[0]?.at ?? "")).sort(compareStrings)[0] ?? "";
  return retirable(entries).flatMap((entry) => {
    if (!DECAYING_KINDS.includes(entry.kind) || used.has(entry.id)) return [];
    if (compareStrings(entry.created, oldest) >= 0) return [];
    entries.set(entry.id, archived(entry, null));
    return [{ id: entry.id, reason: "decay" as const, supersededBy: null }];
  });
}

function enforceBudget(entries: Map<string, KnowledgeEntry>, tasks: readonly Task[], config: AriConfig): Budgeted {
  const active = activeEntries(entries);
  const held = protectedBytes(active);
  if (held > config.knowledge.maxBytes) return { archived: [], protectedBytes: held };
  if (keptBytes(active) > config.knowledge.maxBytes) return { archived: [], protectedBytes: null };
  const uses = new Map<string, number>();
  for (const id of doneTasks(tasks).flatMap((task) => creditedUses(task, entries))) {
    uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const eligible = retirable(entries)
    .filter((entry) => !isProtected(entry))
    .sort((left, right) => (uses.get(left.id) ?? 0) - (uses.get(right.id) ?? 0) || byAge(left, right));
  const result: ArchivedEntry[] = [];
  let bytes = totalBytes(active);
  for (const entry of eligible) {
    if (bytes <= config.knowledge.maxBytes) break;
    entries.set(entry.id, archived(entry, null));
    bytes -= utf8ByteLength(entry.text);
    result.push({ id: entry.id, reason: "budget", supersededBy: null });
  }
  return { archived: result, protectedBytes: null };
}
