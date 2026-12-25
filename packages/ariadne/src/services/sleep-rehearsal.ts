import { compareStrings } from "../domain/compare";
import type { KnowledgeEntry, Task } from "../domain/types";
import { archived, entryFrom } from "./knowledge";
import type { Proposal } from "./sleep-proposal";
import { builtContextPack, doneTasks, survivorFinder } from "./sleep-usage";

export type RehearsalProblem = { entry: string; tasks: string[] };

const PROVISIONAL_PREFIX = "(merged entry ";

export function rehearse(
  proposal: Proposal,
  entries: ReadonlyMap<string, KnowledgeEntry>,
  tasks: readonly Task[],
  window: number,
): RehearsalProblem[] {
  const findBefore = survivorFinder(entries);
  const findAfter = survivorFinder(afterProposal(proposal, entries));
  const lost = new Map<string, string[]>();
  for (const task of rehearsalWindow(tasks, window)) {
    for (const id of task.record.knowledgeUsed) {
      if (findBefore(id) === null || findAfter(id) !== null) continue;
      lost.set(id, [...(lost.get(id) ?? []), task.contract.id]);
    }
  }
  return [...lost.entries()]
    .map(([entry, using]) => ({ entry, tasks: using }))
    .sort((left, right) => compareStrings(left.entry, right.entry));
}

export function rehearsalWindow(tasks: readonly Task[], window: number): Task[] {
  return doneTasks(tasks).filter(builtContextPack).slice(0, window);
}

export function rehearsalMessage(problem: RehearsalProblem): string {
  const tasks = problem.tasks.map((task) => `"${task}"`).join(", ");
  const noun = problem.tasks.length === 1 ? "task" : "tasks";
  return `"${problem.entry}" would no longer be active or replaced by an active entry, but ${noun} ${tasks} used it`;
}

function afterProposal(proposal: Proposal, entries: ReadonlyMap<string, KnowledgeEntry>): Map<string, KnowledgeEntry> {
  const after = new Map(entries);
  proposal.merges.forEach((merge, index) => {
    const id = `${PROVISIONAL_PREFIX}${index})`;
    after.set(id, entryFrom(merge.entry, { created: "", id, sources: [], supersedes: merge.replace }));
    for (const replaced of merge.replace) retire(after, replaced, id);
  });
  for (const id of proposal.archive) retire(after, id, null);
  return after;
}

function retire(entries: Map<string, KnowledgeEntry>, id: string, supersededBy: string | null): void {
  const entry = entries.get(id);
  if (entry !== undefined) entries.set(id, archived(entry, supersededBy));
}
