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

export function creditedUses(task: Task, entries: ReadonlyMap<string, KnowledgeEntry>): string[] {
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
