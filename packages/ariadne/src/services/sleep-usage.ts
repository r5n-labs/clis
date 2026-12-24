import { compareStrings } from "../domain/compare";
import type { KnowledgeEntry, Task } from "../domain/types";

export function doneTasks(tasks: readonly Task[]): Task[] {
  const finishedAt = (task: Task): string =>
    task.record.history.findLast((event) => event.type === "done")?.at ?? task.record.history.at(-1)?.at ?? "";
  return tasks
    .filter((task) => task.record.status === "done")
    .sort(
      (left, right) =>
        compareStrings(finishedAt(right), finishedAt(left)) || compareStrings(left.contract.id, right.contract.id),
    );
}

export function builtContextPack(task: Task): boolean {
  return task.record.knowledgeUsed.length > 0 || (task.record.journalStats?.context ?? 0) > 0;
}

export function creditedUses(task: Task, entries: ReadonlyMap<string, KnowledgeEntry>): string[] {
  return [...new Set(task.record.knowledgeUsed.map((id) => successor(id, entries)))];
}

export function survivorFinder(entries: ReadonlyMap<string, KnowledgeEntry>): (id: string) => KnowledgeEntry | null {
  const replacedBy = replacements(entries);
  return (id) => {
    const seen = new Set<string>();
    const pending = [id];
    for (let current = pending.pop(); current !== undefined; current = pending.pop()) {
      if (seen.has(current)) continue;
      seen.add(current);
      const entry = entries.get(current);
      if (entry === undefined) continue;
      if (entry.status === "active") return entry;
      if (entry.supersededBy !== null) pending.push(entry.supersededBy);
      pending.push(...(replacedBy.get(current) ?? []));
    }
    return null;
  };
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

function replacements(entries: ReadonlyMap<string, KnowledgeEntry>): Map<string, string[]> {
  const replacedBy = new Map<string, string[]>();
  for (const entry of entries.values()) {
    for (const old of entry.supersedes) replacedBy.set(old, [...(replacedBy.get(old) ?? []), entry.id]);
  }
  return replacedBy;
}
