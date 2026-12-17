import { matchesAny } from "../../domain/glob";
import type { Task } from "../../domain/types";
import { runGit, splitNul } from "../repo";
import { outsideAri, RECORD_GLOB } from "../store";
import { taskChanges } from "../task-changes";
import { parentOf } from "../task-history";
import type { TaskHistory } from "./authority";
import { DONE, type GateOutcome, type VerifyContext } from "./context";
import { contractAt, recordAt } from "./record-history";
import { idsOf } from "./selection";

export async function scopeOutcome(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  otherFinishes: readonly string[],
): Promise<GateOutcome> {
  const { root, window } = context;
  const changes = await taskChanges({
    commits: history.commits,
    head: window.head,
    otherFinishes,
    record: task.record,
    root,
    started: history.started?.commit ?? null,
    target: window.target,
    workingTree: window.mode === "local",
  });
  if (changes.problem !== null) return { current: false, details: [changes.problem] };
  const scope = [...task.contract.scope, ...(await companionScopes(context, history, task.contract.id))];
  const outside = outsideAri(changes.files).filter((path) => !matchesAny(path, scope));
  return { current: outside.length === 0, details: outside.map((path) => `outside the scope: ${path}`) };
}

async function companionScopes(context: VerifyContext, history: TaskHistory, id: string): Promise<string[]> {
  const { commits } = history;
  if (commits === null || commits.started !== commits.finished) return [];
  const { root } = context;
  const squash = commits.finished;
  const args = ["diff-tree", "-r", "--no-commit-id", "--name-only", "--no-renames", "-z", "--root", squash];
  const others = idsOf(splitNul((await runGit(root, args)).stdout), RECORD_GLOB).filter((other) => other !== id);
  const parent = await parentOf(root, squash);
  const scopes: string[] = [];
  for (const other of others) {
    if ((await recordAt(root, squash, other))?.status !== DONE) continue;
    const before = parent === null ? null : await recordAt(root, parent, other);
    if (before !== null && before.base !== null) continue;
    const stored = await contractAt(root, squash, other, context.config);
    scopes.push(...(stored?.contract?.scope ?? []));
  }
  return scopes;
}
