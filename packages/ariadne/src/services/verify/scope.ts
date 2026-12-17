import { matchesAny } from "../../domain/glob";
import type { Task } from "../../domain/types";
import { runGit, splitNul } from "../repo";
import { outsideAri, RECORD_GLOB } from "../store";
import { type TaskChanges, taskChanges } from "../task-changes";
import { parentOf } from "../task-history";
import type { TaskHistory } from "./authority";
import { DONE, type GateOutcome, type VerifyContext } from "./context";
import { contractAt, recordAt, shortCommit } from "./record-history";
import { idsOf } from "./selection";

type Companions = { scopes: string[]; tasks: number };

const NO_COMPANIONS: Companions = { scopes: [], tasks: 0 };

export async function windowChanges(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  otherFinishes: readonly string[],
): Promise<TaskChanges> {
  const { root, window } = context;
  return taskChanges({
    commits: history.commits,
    head: window.head,
    otherFinishes,
    record: task.record,
    root,
    started: history.started?.commit ?? null,
    target: window.target,
    workingTree: window.mode === "local",
  });
}

export async function scopeOutcome(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  otherFinishes: readonly string[],
): Promise<GateOutcome> {
  const changes = await windowChanges(context, history, task, otherFinishes);
  if (changes.problem !== null) return { current: false, details: [changes.problem] };
  const companions = await companionScopes(context, history, task.contract.id);
  const scope = [...task.contract.scope, ...companions.scopes];
  const outside = outsideAri(changes.files).filter((path) => !matchesAny(path, scope));
  const details = outside.map((path) => `outside the scope: ${path}`);
  const squash = history.commits?.finished ?? null;
  if (companions.tasks === 0 || squash === null) return { current: outside.length === 0, details };
  const attested = `${shortCommit(squash)} starts and finishes ${companions.tasks + 1} tasks; its paths are checked against the union of their scopes`;
  return { attested, current: outside.length === 0, details };
}

async function companionScopes(context: VerifyContext, history: TaskHistory, id: string): Promise<Companions> {
  const { commits } = history;
  if (commits === null || commits.started !== commits.finished) return NO_COMPANIONS;
  const { root } = context;
  const squash = commits.finished;
  const args = ["diff-tree", "-r", "--no-commit-id", "--name-only", "--no-renames", "-z", "--root", squash];
  const others = idsOf(splitNul((await runGit(root, args)).stdout), RECORD_GLOB).filter((other) => other !== id);
  const parent = await parentOf(root, squash);
  const companions: string[][] = [];
  for (const other of others) {
    if ((await recordAt(root, squash, other))?.status !== DONE) continue;
    const before = parent === null ? null : await recordAt(root, parent, other);
    if (before !== null && before.base !== null) continue;
    const stored = await contractAt(root, squash, other, context.config);
    companions.push(stored?.contract?.scope ?? []);
  }
  return { scopes: companions.flat(), tasks: companions.length };
}
