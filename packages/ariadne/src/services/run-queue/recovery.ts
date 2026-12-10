import { existsSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import { isWaiting } from "../../domain/outcomes";
import type { Clock } from "../clock";
import { groupState, ownerAlive, type ProcessIdentity, stopProvenGroup } from "../process-identity";
import { gitPath } from "../repo";
import { writeAtomically } from "../store";
import { statusAt } from "../task-history";
import { showTask } from "../workflow";
import { branchRef } from "./branch";
import { ancestor, reasonOf, revision, taskGit } from "./git";
import { readLease, removeLease, updateLease, withLeaseLock } from "./lease";
import type { Lease, LeaseState, PersonAction } from "./lease-schema";
import { leasePath, type RunPaths } from "./paths";
import type { Kept, Recovered } from "./report-schema";
import { deleteTaskBranch, removeWorktree, type WorktreeContext } from "./worktree";

export type Mark = "commit" | "settle" | "interrupted" | "gone";
export type Recovery =
  | { kind: "stop" }
  | { kind: "mark"; mark: Mark }
  | { kind: "cleanup" }
  | { kind: "left"; state: LeaseState };
export type RecoveryContext = WorktreeContext & {
  me: ProcessIdentity;
  clock: Clock;
  paths: RunPaths;
  recovered: Recovered[];
  kept: Kept[];
  actions: (lease: Lease, state: LeaseState, question: string | null) => PersonAction | null;
};

export type Ownership = { kind: "mine"; lease: Lease } | { kind: "adopted"; lease: Lease } | { kind: "gone" };
export type Owner = { pid: number; start: string | null };

type AgentFate = "none" | "interrupted" | "gone" | "exited";

const REBASE_DIRECTORIES = ["rebase-merge", "rebase-apply"];
const DONE = "done";

export function sameOwner(lease: Owner, owner: Owner): boolean {
  return lease.pid === owner.pid && lease.start === owner.start;
}

export function ownLease(
  paths: RunPaths,
  id: string,
  me: ProcessIdentity,
  clock: Clock,
  change: ((lease: Lease) => Partial<Lease>) | null = null,
): Ownership {
  return withLeaseLock(paths, id, () => {
    const lease = readLease(paths, id);
    if (lease === null) return { kind: "gone" };
    const mine = sameOwner(lease, me);
    if (!mine && ownerAlive({ pid: lease.pid, start: lease.start })) return { kind: "adopted", lease };
    const fields = change?.(lease) ?? {};
    if (mine && Object.keys(fields).length === 0) return { kind: "mine", lease };
    const owned: Lease = { ...lease, ...fields, pid: me.pid, start: me.start, updated: clock() };
    writeAtomically(leasePath(paths, id), stableStringify(owned));
    return { kind: "mine", lease: owned };
  });
}

export async function recoverLease(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  const id = lease.task;
  if (!existsSync(lease.worktree)) {
    removeLease(context.paths, id);
    return { kind: "stop" };
  }
  if (lease.state === "creating") return removeCreating(context, lease);
  try {
    return await recoverWorktree(context, lease);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    const reason = reasonOf(error);
    write(context, lease, { action: null, agent: null, reason, state: "skipped" });
    keep(context, lease.worktree, reason);
    return { kind: "stop" };
  }
}

async function recoverWorktree(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  const id = lease.task;
  if (await rebaseInProgress(lease.worktree)) {
    if (lease.step !== "rebase") {
      keep(context, lease.worktree, "a rebase is in progress; finish it with 'git rebase --continue'");
      return { kind: "stop" };
    }
    await taskGit(lease.worktree, ["rebase", "--abort"]);
    write(context, lease, { step: null });
    context.recovered.push({ detail: `aborted ari's own rebase in ${lease.worktree}`, id, kind: "rebase-aborted" });
  }
  const fate = await agentFate(context, lease);
  if (fate === null) return { kind: "stop" };
  return classify(context, lease, fate);
}

async function removeCreating(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  const removal = await removeWorktree(context.root, lease.worktree);
  if (!removal.removed) {
    write(context, lease, { reason: removal.reason, state: "skipped" });
    keep(context, lease.worktree, removal.reason ?? "git worktree remove refused");
    return { kind: "stop" };
  }
  await deleteTaskBranch(context, lease.task);
  removeLease(context.paths, lease.task);
  context.recovered.push({
    detail: `removed the worktree ${lease.worktree} that a run was still creating`,
    id: lease.task,
    kind: "creating-removed",
  });
  return { kind: "stop" };
}

async function agentFate(context: RecoveryContext, lease: Lease): Promise<AgentFate | null> {
  const { agent, task: id } = lease;
  if (agent === null) return "none";
  switch (groupState(agent)) {
    case "ours":
      await stopProvenGroup(agent);
      context.recovered.push({ detail: `stopped the agent group ${agent.pgid}`, id, kind: "agent-stopped" });
      return "interrupted";
    case "reused":
      context.recovered.push({
        detail: `pid ${agent.pid} now names another process, so the agent group ${agent.pgid} is gone`,
        id,
        kind: "pid-reused",
      });
      return "gone";
    case "members": {
      const reason = `the agent group ${agent.pgid} outlived its run; ari starts nothing here until the group is empty (list it with 'pgrep -l -g ${agent.pgid}')`;
      write(context, lease, { reason, state: "leftover" });
      return null;
    }
    case "empty":
      if (agent.exited) return "exited";
      context.recovered.push({ detail: `the agent group ${agent.pgid} ended on its own`, id, kind: "agent-gone" });
      return "gone";
  }
}

async function classify(context: RecoveryContext, lease: Lease, fate: AgentFate): Promise<Recovery> {
  const id = lease.task;
  const head = await revision(lease.worktree, "HEAD");
  const tip = await revision(context.root, branchRef(context.branch));
  if (head !== null && tip !== null && head !== lease.fork && (await ancestor(context.root, head, tip))) {
    context.recovered.push({ detail: `the commit ${head} is already on ${context.branch}`, id, kind: "cleaned-up" });
    write(context, lease, { agent: null });
    return { kind: "cleanup" };
  }
  const view = await showTask(lease.worktree, id);
  const { record } = view.task;
  if (record.status === DONE) {
    write(context, lease, { agent: null });
    const committed = head !== null && (await statusAt(lease.worktree, head, id)) === DONE;
    if (committed) {
      write(context, lease, { state: "integration" });
      return { kind: "left", state: "integration" };
    }
    context.recovered.push({ detail: `committing the done task "${id}"`, id, kind: "committed" });
    return { kind: "mark", mark: "commit" };
  }
  if (record.status === "blocked") return left(context, lease, "blocked", record.question);
  if (record.status === "active" && isWaiting(record, view.stage ?? "")) return left(context, lease, "waiting", null);
  if (fate === "exited") {
    context.recovered.push({ detail: "settling the stage that the last turn left", id, kind: "turn-settled" });
    return { kind: "mark", mark: "settle" };
  }
  if (record.status === "active" && (fate === "interrupted" || (lease.state === "running" && fate === "none"))) {
    write(context, lease, { agent: null });
    return { kind: "mark", mark: "interrupted" };
  }
  if (record.status === "active" && fate === "gone") return { kind: "mark", mark: "gone" };
  write(context, lease, { agent: null });
  return { kind: "left", state: lease.state };
}

function left(context: RecoveryContext, lease: Lease, state: LeaseState, question: string | null): Recovery {
  const action = context.actions(lease, state, question);
  write(context, lease, { action, agent: null, reason: question ?? lease.reason, state });
  return { kind: "left", state };
}

async function rebaseInProgress(worktree: string): Promise<boolean> {
  for (const name of REBASE_DIRECTORIES) if (existsSync(await gitPath(worktree, name))) return true;
  return false;
}

function write(context: RecoveryContext, lease: Lease, fields: Partial<Lease>): void {
  updateLease(context.paths, lease.task, (current) => ({ ...current, ...fields, updated: context.clock() }));
}

export function keep(context: Pick<RecoveryContext, "kept">, worktree: string, reason: string): void {
  if (context.kept.some((entry) => entry.worktree === worktree)) return;
  context.kept.push({ reason, worktree });
}
