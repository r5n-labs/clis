import { compareStrings } from "../domain/compare";
import { type EntryDifference, entryDifferences } from "../domain/entry-differences";
import { scopesOverlap } from "../domain/entry-filter";
import { normaliseText } from "../domain/knowledge";
import { similarity } from "../domain/similarity";
import type { AriConfig, KnowledgeEntry, Task } from "../domain/types";

export type MergeCluster = { ids: string[]; similarity: number; differences?: EntryDifference[] };
export type NoteCandidate = { task: string; note: number; at: string; text: string };
export type DecisionOverlap = { ids: [string, string] };
export type SleepCandidates = { clusters: MergeCluster[]; notes: NoteCandidate[]; decisions: DecisionOverlap[] };

const SIMILARITY_DECIMALS = 3;

export function candidatesOf(
  active: readonly KnowledgeEntry[],
  tasks: readonly Task[],
  files: readonly string[],
  config: AriConfig,
): SleepCandidates {
  return { clusters: clusters(active, config), decisions: decisionOverlaps(active, files), notes: notes(tasks) };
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
  const byId = new Map(active.map((entry) => [entry.id, entry]));
  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([rootId, ids]) => clusterOf(ids, best.get(rootId) ?? 0, byId))
    .sort((left, right) => compareStrings(left.ids[0] ?? "", right.ids[0] ?? ""));
}

function clusterOf(ids: string[], score: number, byId: ReadonlyMap<string, KnowledgeEntry>): MergeCluster {
  const members = ids.flatMap((id) => {
    const entry = byId.get(id);
    return entry === undefined ? [] : [entry];
  });
  const differences = entryDifferences(members);
  return { ids, similarity: round(score), ...(differences.length > 0 ? { differences } : {}) };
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
