import { existsSync, readFileSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { normaliseText } from "../domain/knowledge";
import { markNotesPromoted, withJournalStats, withKnowledgeUsed } from "../domain/record";
import { similarity } from "../domain/similarity";
import { utf8ByteLength } from "../domain/tokens";
import type { AriConfig, JournalEvent, KnowledgeEntry, KnowledgeKind, Task, TaskRecord } from "../domain/types";
import {
  readList,
  readNonNegativeInteger,
  readObject,
  readOptional,
  readRequired,
  readString,
  type UnknownRecord,
  withValidation,
} from "../domain/validate";
import { journalBatches, journalTail } from "./journal";
import {
  archived,
  createEntry,
  dateOf,
  type EntryDraft,
  isProtected,
  readDraft,
  repositoryFiles,
  rewriteEntry,
  scopesOverlap,
} from "./knowledge";
import {
  CONTEXT_IDS_KEY,
  knowledgeIds,
  listKnowledge,
  readConfig,
  removeJournal,
  stateDirectory,
  listTasks as storedTasks,
  updateRecord,
} from "./store";
import type { Clock } from "./workflow";

export type ArchiveReason = "duplicate" | "decay" | "budget";
export type PrunedJournal = { task: string; events: number };
export type ArchivedEntry = { id: string; reason: ArchiveReason; supersededBy: string | null };
export type MergeCluster = { ids: string[]; similarity: number };
export type NoteCandidate = { task: string; note: number; at: string; text: string };
export type DecisionOverlap = { ids: [string, string] };
export type SleepCandidates = { clusters: MergeCluster[]; notes: NoteCandidate[]; decisions: DecisionOverlap[] };
export type SleepReport = {
  pruned: PrunedJournal[];
  archived: ArchivedEntry[];
  activeBytes: number;
  maxBytes: number;
  candidates: SleepCandidates;
};
export type Proposal = { merges: ProposedMerge[]; promotions: ProposedPromotion[]; archive: string[] };
export type ProposedMerge = { replace: string[]; entry: EntryDraft };
export type ProposedPromotion = { task: string; notes: number[]; entry: EntryDraft };
export type CreatedEntry = { id: string; kind: KnowledgeKind; origin: "merge" | "promotion" };
export type AppliedProposal = {
  created: CreatedEntry[];
  archived: { id: string; supersededBy: string | null }[];
  promoted: { task: string; notes: number[] }[];
};
export type ApplyOptions = { force?: boolean; clock?: Clock };

const DECAYING_KINDS: readonly KnowledgeKind[] = ["fact", "pattern", "gotcha"];
const SIMILARITY_DECIMALS = 3;
const PROPOSAL_KEYS = ["merges", "promotions", "archive"];
const MERGE_KEYS = ["replace", "entry"];
const PROMOTION_KEYS = ["task", "notes", "entry"];
const ENTRY_KEYS = ["kind", "scope", "text"];
const PROPOSAL_HINT = "Fix the proposal file, then run 'ari sleep --apply <file>' again";
const MIN_MERGED = 1;

const systemClock: Clock = () => new Date().toISOString();

export async function sleep(root: string): Promise<SleepReport> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const { tasks: listed } = storedTasks(root, config);
  const pruned: PrunedJournal[] = [];
  const tasks = listed.map((task) => {
    const { id } = task.contract;
    if (task.record.status !== "done" || journalTail(state, id, 1).length === 0) return task;
    let events = 0;
    const record = updateRecord(root, state, id, (fresh) => {
      let consolidating = fresh;
      for (const batch of journalBatches(state, id)) {
        consolidating = consolidated(consolidating, batch);
        events += batch.length;
      }
      return consolidating;
    });
    removeJournal(state, id);
    pruned.push({ events, task: id });
    return { contract: task.contract, record };
  });

  const entries = new Map(listKnowledge(root).map((entry) => [entry.id, entry]));
  const archivedEntries = [
    ...deduplicate(entries, config),
    ...decay(entries, tasks, config),
    ...enforceBudget(entries, tasks, config),
  ];
  for (const { id } of archivedEntries) {
    const entry = entries.get(id);
    if (entry !== undefined) rewriteEntry(root, entry);
  }
  const active = activeEntries(entries);
  const files = await repositoryFiles(root);
  return {
    activeBytes: totalBytes(active),
    archived: archivedEntries,
    candidates: { clusters: clusters(active, config), decisions: decisionOverlaps(active, files), notes: notes(tasks) },
    maxBytes: config.knowledge.maxBytes,
    pruned,
  };
}

export function readProposalFile(path: string, config: AriConfig): Proposal {
  if (!existsSync(path)) throw new Exit(`The proposal file ${path} does not exist`, PROPOSAL_HINT);
  let value: unknown;
  try {
    value = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`The proposal file ${path} is not valid JSON (${reason})`, PROPOSAL_HINT);
  }
  return withValidation("sleep proposal", PROPOSAL_HINT, () => readProposal(value, config.knowledge.maxEntryBytes));
}

export async function applyProposal(root: string, file: string, options: ApplyOptions = {}): Promise<AppliedProposal> {
  const config = readConfig(root);
  const state = await stateDirectory(root);
  const proposal = readProposalFile(file, config);
  const entries = new Map(listKnowledge(root).map((entry) => [entry.id, entry]));
  const { tasks } = storedTasks(root, config);
  const records = new Map(tasks.map((task) => [task.contract.id, task.record]));
  const problems = proposalProblems(proposal, entries, records, options.force === true);
  if (problems.length > 0) {
    const list = problems.map((problem) => `  - ${problem}`).join("\n");
    throw new Exit(`The sleep proposal has ${problems.length} problem(s):\n${list}`, PROPOSAL_HINT);
  }

  const created = dateOf((options.clock ?? systemClock)());
  const taken = new Set(knowledgeIds(root));
  const retired: KnowledgeEntry[] = [];
  const createdView: CreatedEntry[] = [];
  for (const merge of proposal.merges) {
    const replaced = merge.replace.map((id) => entries.get(id)).filter((entry) => entry !== undefined);
    const sources = [...new Set(replaced.flatMap((entry) => entry.sources))].sort(compareStrings);
    const { id } = createEntry(root, merge.entry, { created, sources, supersedes: [...merge.replace] }, taken);
    retired.push(...replaced.map((entry) => archived(entry, id)));
    createdView.push({ id, kind: merge.entry.kind, origin: "merge" });
  }
  for (const promotion of proposal.promotions) {
    const origin = { created, sources: [promotion.task], supersedes: [] };
    const { id } = createEntry(root, promotion.entry, origin, taken);
    createdView.push({ id, kind: promotion.entry.kind, origin: "promotion" });
  }
  for (const id of proposal.archive) {
    const entry = entries.get(id);
    if (entry !== undefined) retired.push(archived(entry, null));
  }

  for (const entry of retired) rewriteEntry(root, entry);
  for (const { notes: indices, task } of proposal.promotions) {
    updateRecord(root, state, task, (fresh) => markNotesPromoted(fresh, indices));
  }
  return {
    archived: retired.map((entry) => ({ id: entry.id, supersededBy: entry.supersededBy })),
    created: createdView,
    promoted: proposal.promotions.map((promotion) => ({ notes: [...promotion.notes], task: promotion.task })),
  };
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

function creditedUses(task: Task, entries: ReadonlyMap<string, KnowledgeEntry>): string[] {
  return [...new Set(task.record.knowledgeUsed.map((id) => successor(id, entries)))];
}

function successor(id: string, entries: ReadonlyMap<string, KnowledgeEntry>): string {
  const seen = new Set([id]);
  let current = id;
  for (;;) {
    const next = entries.get(current)?.supersededBy ?? null;
    if (next === null || seen.has(next) || !entries.has(next)) return current;
    seen.add(next);
    current = next;
  }
}

function doneTasks(tasks: readonly Task[]): Task[] {
  const finishedAt = (task: Task): string =>
    task.record.history.findLast((event) => event.type === "done")?.at ?? task.record.history.at(-1)?.at ?? "";
  return tasks
    .filter((task) => task.record.status === "done")
    .sort(
      (left, right) =>
        compareStrings(finishedAt(right), finishedAt(left)) || compareStrings(left.contract.id, right.contract.id),
    );
}

function textSimilarity(left: string, right: string, floor: number): number {
  const a = normaliseText(left);
  const b = normaliseText(right);
  const longest = Math.max(a.length, b.length);
  if (longest > 0 && Math.min(a.length, b.length) / longest < floor) return 0;
  return similarity(a, b);
}

function clusters(active: readonly KnowledgeEntry[], config: AriConfig): MergeCluster[] {
  const parent = new Map(active.map((entry) => [entry.id, entry.id]));
  const best = new Map<string, number>();
  const find = (id: string): string => {
    const next = parent.get(id) ?? id;
    return next === id ? id : find(next);
  };
  active.forEach((left, index) => {
    for (const right of active.slice(index + 1)) {
      const score = textSimilarity(left.text, right.text, config.knowledge.mergeSimilarity);
      if (score < config.knowledge.mergeSimilarity) continue;
      const [a, b] = [find(left.id), find(right.id)].sort(compareStrings) as [string, string];
      parent.set(b, a);
      best.set(a, Math.max(best.get(a) ?? 0, best.get(b) ?? 0, score));
    }
  });
  const groups = new Map<string, string[]>();
  for (const entry of active) {
    const rootId = find(entry.id);
    groups.set(rootId, [...(groups.get(rootId) ?? []), entry.id]);
  }
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([rootId, ids]) => ({ ids, similarity: round(best.get(rootId) ?? 0) }))
    .sort((left, right) => compareStrings(left.ids[0] ?? "", right.ids[0] ?? ""));
}

function notes(tasks: readonly Task[]): NoteCandidate[] {
  return tasks
    .filter((task) => task.record.status === "done")
    .flatMap((task) =>
      task.record.notes.flatMap((note, index) =>
        note.promoted ? [] : [{ at: note.at, note: index, task: task.contract.id, text: note.text }],
      ),
    );
}

function decisionOverlaps(active: readonly KnowledgeEntry[], files: readonly string[]): DecisionOverlap[] {
  const decisions = active.filter((entry) => entry.kind === "decision");
  return decisions.flatMap((left, index) =>
    decisions
      .slice(index + 1)
      .filter((right) => scopesOverlap(left.scope, right.scope, files))
      .map((right) => ({ ids: [left.id, right.id] as [string, string] })),
  );
}

function round(value: number): number {
  const factor = 10 ** SIMILARITY_DECIMALS;
  return Math.round(value * factor) / factor;
}

function readProposal(value: unknown, limit: number): Proposal {
  const raw = readObject(value, "proposal", PROPOSAL_KEYS);
  return {
    archive: readOptional(raw.archive, [], (items) => readList(items, "archive", readString)),
    merges: readOptional(raw.merges, [], (items) =>
      readList(items, "merges", (item, path) => {
        const merge = readObject(item, path, MERGE_KEYS);
        return {
          entry: readEntry(merge.entry, `${path}.entry`, limit),
          replace: readRequired(merge.replace, `${path}.replace`, (list, listPath) =>
            readList(list, listPath, readString),
          ),
        };
      }),
    ),
    promotions: readOptional(raw.promotions, [], (items) =>
      readList(items, "promotions", (item, path) => {
        const promotion = readObject(item, path, PROMOTION_KEYS);
        return {
          entry: readEntry(promotion.entry, `${path}.entry`, limit),
          notes: readRequired(promotion.notes, `${path}.notes`, (list, listPath) =>
            readList(list, listPath, readNonNegativeInteger),
          ),
          task: readRequired(promotion.task, `${path}.task`, readString),
        };
      }),
    ),
  };
}

function readEntry(value: unknown, path: string, limit: number): EntryDraft {
  const entry: UnknownRecord = readRequired(value, path, (item, itemPath) => readObject(item, itemPath, ENTRY_KEYS));
  return readDraft({ kind: entry.kind, scope: entry.scope ?? [], text: entry.text }, path, limit);
}

function proposalProblems(
  proposal: Proposal,
  entries: ReadonlyMap<string, KnowledgeEntry>,
  records: ReadonlyMap<string, TaskRecord>,
  force: boolean,
): string[] {
  const problems: string[] = [];
  const claimed = new Map<string, string>();
  const claim = (id: string, where: string): void => {
    const entry = entries.get(id);
    const previous = claimed.get(id);
    if (entry === undefined) problems.push(`${where} names the unknown entry "${id}"`);
    else if (entry.status !== "active") problems.push(`${where} names the archived entry "${id}"`);
    else if (isProtected(entry) && !force) {
      problems.push(`${where} retires the ${entry.kind} "${id}"; pass --force to retire ${entry.kind} entries`);
    }
    if (previous !== undefined) problems.push(`${where} names "${id}", which ${previous} already retires`);
    claimed.set(id, where);
  };
  proposal.merges.forEach((merge, index) => {
    if (merge.replace.length < MIN_MERGED) problems.push(`merges[${index}].replace is empty`);
    merge.replace.forEach((id, item) => {
      claim(id, `merges[${index}].replace[${item}]`);
    });
  });
  proposal.archive.forEach((id, index) => {
    claim(id, `archive[${index}]`);
  });
  const promoted = new Map<string, Set<number>>();
  proposal.promotions.forEach((promotion, index) => {
    const where = `promotions[${index}]`;
    const record = records.get(promotion.task);
    if (record === undefined) {
      problems.push(`${where}.task names the unknown or unreadable task "${promotion.task}"`);
      return;
    }
    if (promotion.notes.length === 0) problems.push(`${where}.notes is empty`);
    const seen = promoted.get(promotion.task) ?? new Set<number>();
    for (const note of promotion.notes) {
      const found = record.notes[note];
      if (found === undefined) problems.push(`${where}.notes names note ${note}, but "${promotion.task}" has none`);
      else if (found.promoted) problems.push(`${where}.notes names note ${note}, which is already promoted`);
      if (seen.has(note)) problems.push(`${where}.notes names note ${note} of "${promotion.task}" twice`);
      seen.add(note);
    }
    promoted.set(promotion.task, seen);
  });
  return problems;
}
