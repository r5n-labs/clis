import { matchesAny } from "../../domain/glob";
import type { Task } from "../../domain/types";
import { scopedPaths } from "../ari-paths";
import { runGit, splitNul } from "../repo";
import { RECORD_GLOB } from "../store";
import { type TaskChanges, taskChanges } from "../task-changes";
import { parentOf } from "../task-history";
import type { TaskHistory } from "./authority";
import { DONE, type GateOutcome, type VerifyContext } from "./context";
import { isPushedSquash } from "./local";
import { contractAt, recordAt, shortCommit } from "./record-history";
import { artifactsAt } from "./reference";
import { idsOf, isOccupying } from "./selection";

export type ScopeBasis = { otherFinishes: readonly string[]; artifacts: readonly string[] };
export type Companions = { scopes: string[]; artifacts: string[]; tasks: number; started: number; finished: number };

export const NO_COMPANIONS: Companions = { artifacts: [], finished: 0, scopes: [], started: 0, tasks: 0 };

export async function windowChanges(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  otherFinishes: readonly string[],
): Promise<TaskChanges> {
  const { root, window } = context;
  const { commits } = history;
  const target = commits !== null && (await isPushedSquash(root, window, commits)) ? commits.finished : window.target;
  return taskChanges({
    commits: history.commits,
    head: window.head,
    otherFinishes,
    record: task.record,
    root,
    started: history.started?.commit ?? null,
    target,
    workingTree: window.mode === "local",
  });
}

export async function scopeOutcome(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  basis: ScopeBasis,
): Promise<GateOutcome> {
  const changes = await windowChanges(context, history, task, basis.otherFinishes);
  if (changes.problem !== null) return { current: false, details: [changes.problem] };
  const companions = await companionScopes(context, history, task.contract.id);
  const scope = [...task.contract.scope, ...companions.scopes];
  const artifacts = [...basis.artifacts, ...companions.artifacts];
  const outside = scopedPaths(changes.files, artifacts).filter((path) => !matchesAny(path, scope));
  const details = outside.map((path) => `outside the scope: ${path}`);
  const squash = history.commits?.finished ?? null;
  if (companions.tasks === 0 || squash === null) return { current: outside.length === 0, details };
  const attested = `${shortCommit(squash)} ${squashTasks(companions)}; its paths are checked against the union of their scopes`;
  return { attested, current: outside.length === 0, details };
}

export async function companionScopes(context: VerifyContext, history: TaskHistory, id: string): Promise<Companions> {
  const { commits } = history;
  if (commits === null || commits.started !== commits.finished) return NO_COMPANIONS;
  const { root } = context;
  const squash = commits.finished;
  const args = ["diff-tree", "-r", "--no-commit-id", "--name-only", "--no-renames", "-z", "--root", squash];
  const others = idsOf(splitNul((await runGit(root, args)).stdout), RECORD_GLOB).filter((other) => other !== id);
  const parent = await parentOf(root, squash);
  const pushed = await isPushedSquash(root, context.window, commits);
  const counts = pushed ? isOccupying : isDone;
  const companions: Companions = { artifacts: [], finished: 0, scopes: [], started: 0, tasks: 0 };
  for (const other of others) {
    const status = (await recordAt(root, squash, other))?.status;
    if (!counts(status)) continue;
    const before = parent === null ? null : await recordAt(root, parent, other);
    const startedHere = before === null || before.base === null;
    if (!startedHere && !(pushed && status === DONE && before.status !== DONE)) continue;
    const contract = (await contractAt(root, squash, other, context.config))?.contract ?? null;
    companions.tasks += 1;
    if (startedHere) companions.started += 1;
    if (status === DONE) companions.finished += 1;
    if (contract === null) continue;
    companions.scopes.push(...contract.scope);
    companions.artifacts.push(...(await artifactsAt(context, squash, contract.pack, other)));
  }
  return companions;
}

function isDone(status: unknown): boolean {
  return status === DONE;
}

export function squashTasks({ finished, started, tasks }: Companions): string {
  if (started === tasks && finished === tasks) return `starts and finishes ${tasks + 1} tasks`;
  return `starts ${started + 1} ${started === 0 ? "task" : "tasks"} and finishes ${finished + 1}`;
}
