import type { Contract, Task, TaskStatus } from "./types";

export const PRIORITIES = ["critical", "high", "normal", "low"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const DEFAULT_PRIORITY: Priority = "normal";
export const MAX_LABELS = 20;
export const MAX_LABEL_LENGTH = 100;

const PRIORITY_RANKS: Readonly<Record<Priority, number>> = { critical: 0, high: 1, low: 3, normal: 2 };
const INHERITING_STATUSES: readonly TaskStatus[] = ["ready", "draft"];
const LABEL_SEPARATOR = ",";
const WHITESPACE = /\s/;

type Prioritised = Pick<Contract, "priority">;
type Labelled = Pick<Contract, "labels">;

export function isPriority(value: string): value is Priority {
  return PRIORITIES.some((priority) => priority === value);
}

export function priorityOf(contract: Prioritised): Priority {
  return contract.priority ?? DEFAULT_PRIORITY;
}

export function labelsOf(contract: Labelled): readonly string[] {
  return contract.labels ?? [];
}

export function priorityRank(priority: Priority): number {
  return PRIORITY_RANKS[priority];
}

export function hasAnyLabel(contract: Labelled, wanted: readonly string[]): boolean {
  return labelsOf(contract).some((label) => wanted.includes(label));
}

export function labelProblems(labels: readonly string[]): string[] {
  const repeated = [...new Set(labels.filter((label, index) => labels.indexOf(label) < index))];
  const malformed = labels.filter(
    (label) => label.length > 0 && (WHITESPACE.test(label) || label.includes(LABEL_SEPARATOR)),
  );
  const long = labels.filter((label) => label.length > MAX_LABEL_LENGTH);
  return [
    ...(labels.length > MAX_LABELS ? [`labels must list at most ${MAX_LABELS} labels, got ${labels.length}`] : []),
    ...(labels.includes("") ? ["labels must not contain an empty label"] : []),
    ...(repeated.length > 0 ? [`labels must not repeat a label (${quoted(repeated)})`] : []),
    ...(malformed.length > 0 ? [`labels must not contain whitespace or a comma (${quoted(malformed)})`] : []),
    ...(long.length > 0 ? [`labels must be at most ${MAX_LABEL_LENGTH} characters each (${long.length} longer)`] : []),
  ];
}

export function effectivePriorities(tasks: readonly Task[]): (id: string) => Priority {
  const byId = new Map(tasks.map((task) => [task.contract.id, task]));
  const dependents = new Map<string, string[]>();
  for (const task of tasks) {
    if (!INHERITING_STATUSES.includes(task.record.status)) continue;
    for (const dependency of task.contract.depends) {
      const listed = dependents.get(dependency);
      if (listed === undefined) dependents.set(dependency, [task.contract.id]);
      else listed.push(task.contract.id);
    }
  }
  const known = new Map<string, Priority>();
  return (id) => {
    const cached = known.get(id);
    if (cached !== undefined) return cached;
    const own = byId.get(id);
    let best = own === undefined ? DEFAULT_PRIORITY : priorityOf(own.contract);
    const visited = new Set([id]);
    const pending = [...(dependents.get(id) ?? [])];
    for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
      if (visited.has(next)) continue;
      visited.add(next);
      const dependent = byId.get(next);
      if (dependent === undefined) continue;
      const priority = priorityOf(dependent.contract);
      if (priorityRank(priority) < priorityRank(best)) best = priority;
      pending.push(...(dependents.get(next) ?? []));
    }
    known.set(id, best);
    return best;
  };
}

function quoted(labels: readonly string[]): string {
  return labels.map((label) => JSON.stringify(label)).join(", ");
}
