import { compareStrings } from "../domain/compare";
import { withJournalStats, withKnowledgeUsed } from "../domain/record";
import { utf8ByteLength } from "../domain/tokens";
import type { AriConfig, JournalEvent, KnowledgeEntry, KnowledgeKind, Task, TaskRecord } from "../domain/types";
import { journalBatches, journalTail } from "./journal";
import { archived, dateOf, isProtected, repositoryFiles } from "./knowledge";
import { candidatesOf, type SleepCandidates, textSimilarity } from "./sleep-candidates";
import { commitRetirements, type EntryChange, entryChanges, type Retirement } from "./sleep-changes";
import { type SleepFacts, sleepDue } from "./sleep-due";
import { withSleepLock, writeLedger } from "./sleep-ledger";
import type { ArchiveReason, PrunedJournal } from "./sleep-ledger-types";
import { creditedUses, doneTasks } from "./sleep-usage";
import {
  CONTEXT_IDS_KEY,
  listKnowledge,
  readConfig,
  removeJournal,
  stateDirectory,
  listTasks as storedTasks,
  updateRecord,
} from "./store";
import type { Clock } from "./workflow";

export type ArchivedEntry = { id: string; reason: ArchiveReason; supersededBy: string | null };
export type SleepOptions = { clock?: Clock };
export type SleepReport = {
  pruned: PrunedJournal[];
  archived: ArchivedEntry[];
  activeBytes: number;
  maxBytes: number;
  candidates: SleepCandidates;
  ledger: string;
};
export type SleepPreview = Omit<SleepReport, "ledger"> & { dryRun: true; changes: EntryChange[] };
export type FactsOptions = { candidates?: boolean };

type Pass = Omit<SleepReport, "ledger"> & { retirements: Retirement[] };

const DECAYING_KINDS: readonly KnowledgeKind[] = ["fact", "pattern", "gotcha"];

const systemClock: Clock = () => new Date().toISOString();

export async function sleep(root: string, options: SleepOptions = {}): Promise<SleepReport> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const files = await repositoryFiles(root);
  const at = (options.clock ?? systemClock)();
  return withSleepLock(state, () => {
    const { retirements, ...report } = runPass(root, state, config, files, true);
    const entry = writeLedger(state, at, {
      archived: commitRetirements(root, retirements),
      created: [],
      forced: false,
      kind: "pass",
      promoted: [],
      proposal: null,
      pruned: report.pruned,
      reason: null,
    });
    return { ...report, ledger: entry.id };
  });
}

export async function previewSleep(root: string): Promise<SleepPreview> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const files = await repositoryFiles(root);
  const { retirements, ...report } = runPass(root, state, config, files, false);
  return { ...report, changes: entryChanges(root, retirements, []), dryRun: true };
}

export async function readSleepFacts(root: string, options: FactsOptions = {}): Promise<SleepFacts> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const { tasks } = storedTasks(root, config);
  const active = activeEntries(new Map(listKnowledge(root).map((entry) => [entry.id, entry])));
  const candidates =
    options.candidates === false
      ? { clusters: [], decisions: [], notes: [] }
      : candidatesOf(active, tasks, await repositoryFiles(root), config);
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
  };
}

export async function sleepWhenPending(root: string): Promise<SleepReport | null> {
  const due = sleepDue(await readSleepFacts(root, { candidates: false }));
  return due.due ? sleep(root) : null;
}

function runPass(root: string, state: string, config: AriConfig, files: readonly string[], write: boolean): Pass {
  const { tasks: listed } = storedTasks(root, config);
  const { pruned, tasks } = consolidateJournals(root, state, listed, write);
  const entries = new Map(listKnowledge(root).map((entry) => [entry.id, entry]));
  const archivedEntries = [
    ...deduplicate(entries, config),
    ...decay(entries, tasks, config),
    ...enforceBudget(entries, tasks, config),
  ];
  const retirements = archivedEntries.flatMap(({ id, reason }) => {
    const after = entries.get(id);
    return after === undefined ? [] : [{ after, reason }];
  });
  const active = activeEntries(entries);
  return {
    activeBytes: totalBytes(active),
    archived: archivedEntries,
    candidates: candidatesOf(active, tasks, files, config),
    maxBytes: config.knowledge.maxBytes,
    pruned,
    retirements,
  };
}

function consolidateJournals(
  root: string,
  state: string,
  listed: readonly Task[],
  write: boolean,
): { tasks: Task[]; pruned: PrunedJournal[] } {
  const pruned: PrunedJournal[] = [];
  const tasks = listed.map((task) => {
    const { id } = task.contract;
    if (!hasJournal(state, task)) return task;
    let events = 0;
    const consolidate = (record: TaskRecord): TaskRecord => {
      const folded = foldJournal(record, state, id);
      events = folded.events;
      return folded.record;
    };
    const record = write ? updateRecord(root, state, id, consolidate) : consolidate(task.record);
    if (write) removeJournal(state, id);
    pruned.push({ events, task: id });
    return { contract: task.contract, record };
  });
  return { pruned, tasks };
}

function hasJournal(state: string, task: Task): boolean {
  return task.record.status === "done" && journalTail(state, task.contract.id, 1).length > 0;
}

function foldJournal(record: TaskRecord, state: string, id: string): { record: TaskRecord; events: number } {
  let folded = record;
  let events = 0;
  for (const batch of journalBatches(state, id)) {
    folded = consolidated(folded, batch);
    events += batch.length;
  }
  return { events, record: folded };
}

function consolidated(record: TaskRecord, journal: readonly JournalEvent[]): TaskRecord {
  const used = journal.flatMap((event) => {
    const ids = event.detail[CONTEXT_IDS_KEY];
    return event.type === "context" && Array.isArray(ids) ? ids : [];
  });
  return withJournalStats(withKnowledgeUsed(record, used), journal);
}

function activeEntries(entries: ReadonlyMap<string, KnowledgeEntry>): KnowledgeEntry[] {
  return [...entries.values()].filter((entry) => entry.status === "active").sort((a, b) => compareStrings(a.id, b.id));
}

function totalBytes(entries: readonly KnowledgeEntry[]): number {
  return entries.reduce((sum, entry) => sum + utf8ByteLength(entry.text), 0);
}

function byAge(left: KnowledgeEntry, right: KnowledgeEntry): number {
  return compareStrings(left.created, right.created) || compareStrings(left.id, right.id);
}

function deduplicate(entries: Map<string, KnowledgeEntry>, config: AriConfig): ArchivedEntry[] {
  const kept: KnowledgeEntry[] = [];
  const result: ArchivedEntry[] = [];
  for (const entry of activeEntries(entries)
    .filter((candidate) => !isProtected(candidate))
    .sort(byAge)) {
    const original = kept.find(
      (candidate) =>
        candidate.kind === entry.kind &&
        textSimilarity(candidate.text, entry.text, config.knowledge.duplicateSimilarity) >=
          config.knowledge.duplicateSimilarity,
    );
    if (original === undefined) {
      kept.push(entry);
      continue;
    }
    entries.set(entry.id, archived(entry, original.id));
    result.push({ id: entry.id, reason: "duplicate", supersededBy: original.id });
  }
  return result;
}

function decay(entries: Map<string, KnowledgeEntry>, tasks: readonly Task[], config: AriConfig): ArchivedEntry[] {
  const window = doneTasks(tasks).slice(0, config.knowledge.decayAfterTasks);
  if (window.length < config.knowledge.decayAfterTasks) return [];
  const used = new Set(window.flatMap((task) => creditedUses(task, entries)));
  const oldest = window.map((task) => dateOf(task.record.history[0]?.at ?? "")).sort(compareStrings)[0] ?? "";
  return activeEntries(entries).flatMap((entry) => {
    if (!DECAYING_KINDS.includes(entry.kind) || used.has(entry.id)) return [];
    if (compareStrings(entry.created, oldest) >= 0) return [];
    entries.set(entry.id, archived(entry, null));
    return [{ id: entry.id, reason: "decay" as const, supersededBy: null }];
  });
}

function enforceBudget(
  entries: Map<string, KnowledgeEntry>,
  tasks: readonly Task[],
  config: AriConfig,
): ArchivedEntry[] {
  const uses = new Map<string, number>();
  for (const id of doneTasks(tasks).flatMap((task) => creditedUses(task, entries))) {
    uses.set(id, (uses.get(id) ?? 0) + 1);
  }
  const eligible = activeEntries(entries)
    .filter((entry) => !isProtected(entry))
    .sort((left, right) => (uses.get(left.id) ?? 0) - (uses.get(right.id) ?? 0) || byAge(left, right));
  const result: ArchivedEntry[] = [];
  let bytes = totalBytes(activeEntries(entries));
  for (const entry of eligible) {
    if (bytes <= config.knowledge.maxBytes) break;
    entries.set(entry.id, archived(entry, null));
    bytes -= utf8ByteLength(entry.text);
    result.push({ id: entry.id, reason: "budget", supersededBy: null });
  }
  return result;
}
