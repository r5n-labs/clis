import { existsSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { isWaiting } from "../../domain/outcomes";
import type { TaskStatus } from "../../domain/types";
import type { Clock } from "../clock";
import { groupState, ownerAlive, type ProcessIdentity, stopProvenGroup } from "../process-identity";
import { gitPath } from "../repo";
import { recordedResult } from "../run-turn";
import { readActive, readRecord } from "../store";
import type { TaskView } from "../workflow";
import { contractReason, personAction, recoveryReason, trustReady, untrustedReason, type WaitsFor } from "./actions";
import { branchRef } from "./branch";
import { ancestor, reasonOf, revision, taskGit, taskHead, taskStateDirectory } from "./git";
import { keep, keepRefused } from "./kept";
import { readLease, removeLease, storeLease, updateLease, withLeaseLock } from "./lease";
import type { Lease, LeaseAgent, LeaseState } from "./lease-schema";
import type { RunPaths } from "./paths";
import type { Kept, Recovered } from "./report-schema";
import { committedStatus, isFileError, readInTaskWorktree, taskInputsChanged, taskView } from "./task-view";
import { deleteTaskBranch, removeWorktree, type WorktreeContext } from "./worktree";

export type Mark = "commit" | "settle" | "recorded" | "interrupted" | "gone";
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
};

export type Ownership = { kind: "mine"; lease: Lease } | { kind: "adopted"; lease: Lease } | { kind: "gone" };
export type Owner = { pid: number; start: string | null };

type AgentFate = "none" | "interrupted" | "gone" | "exited";
type Start = "never" | "reset" | "started";

const REBASE_DIRECTORIES = ["rebase-merge", "rebase-apply"];
const DONE = "done";
const READY = "ready";
const CREATING_CAUSE = "a run ended while it was creating this worktree";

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
    const owned = storeLease(paths, { ...lease, ...fields, pid: me.pid, start: me.start, updated: clock() });
    return { kind: "mine", lease: owned };
  });
}

export async function recoverLease(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  try {
    return await recoverPresent(context, lease);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return keptAfterError(context, lease, error);
  }
}

async function releasedAgent(context: RecoveryContext, lease: Lease): Promise<Partial<Lease>> {
  const { agent, task: id } = lease;
  if (agent === null) return {};
  const state = groupState(agent);
  if (state === "members") return {};
  if (state === "ours") {
    await stopProvenGroup(agent);
    context.recovered.push({ detail: `stopped the agent group ${agent.pgid}`, id, kind: "agent-stopped" });
  }
  return { agent: null };
}

async function recoverPresent(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  if (!existsSync(lease.worktree)) return recoverMissing(context, lease);
  if (lease.state === "creating") return recoverCreating(context, lease);
  const start = lease.state === "skipped" ? await startOf(lease) : "started";
  if (start !== "started") return restart(context, lease, start === "reset");
  return recoverWorktree(context, lease);
}

async function recoverMissing(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  if ((await agentFate(context, lease)) === null) return { kind: "stop" };
  const removal = await removeWorktree(context.root, lease.worktree);
  if (removal.removed) {
    removeLease(context.paths, lease.task);
    return { kind: "stop" };
  }
  write(context, lease, { action: null, agent: null, reason: removal.reason, state: "skipped" });
  keep(context, lease.worktree, removal.reason);
  return { kind: "stop" };
}

async function keptAfterError(context: RecoveryContext, lease: Lease, error: Exit): Promise<Recovery> {
  const reason = recoveryReason(lease, reasonOf(error));
  const agent = await releasedAgent(context, lease);
  const skipped: Partial<Lease> = { ...agent, action: null, reason, state: "skipped" };
  writeIfPossible(context, lease, lease.state === "blocked" ? agent : skipped);
  keep(context, lease.worktree, reason);
  return { kind: "stop" };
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

async function recoverCreating(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  const status = recordStatus(lease);
  if (status === null || status === READY) return removeCreating(context, lease);
  write(context, lease, { state: "running" });
  return recoverWorktree(context, { ...lease, state: "running" });
}

async function removeCreating(context: RecoveryContext, lease: Lease): Promise<Recovery> {
  const removal = await removeWorktree(context.root, lease.worktree);
  if (!removal.removed) {
    write(context, lease, { action: null, reason: lease.reason ?? CREATING_CAUSE, state: "skipped" });
    await keepRefused(context, lease.worktree, removal.reason);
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

async function restart(context: RecoveryContext, lease: Lease, reset: boolean): Promise<Recovery> {
  const removal = await removeWorktree(context.root, lease.worktree);
  if (!removal.removed) {
    const reason = await keepRefused(context, lease.worktree, removal.reason, reset ? lease : null);
    write(context, lease, { action: null, agent: null, ...(reason === null ? {} : { reason }) });
    return { kind: "stop" };
  }
  await deleteTaskBranch(context, lease.task);
  removeLease(context.paths, lease.task);
  context.recovered.push({
    detail: `removed the clean worktree ${lease.worktree} of a skipped task whose record still reads ready, so it starts afresh`,
    id: lease.task,
    kind: "restarted",
  });
  return { kind: "stop" };
}

async function startOf(lease: Lease): Promise<Start> {
  try {
    if ((await taskHead(lease.worktree)) !== lease.fork) return "started";
  } catch (error) {
    if (error instanceof Exit) return "started";
    throw error;
  }
  const status = recordStatus(lease);
  if (status !== null && status !== READY) return "started";
  const named = await pointerNames(lease);
  if (status === READY) return named === true ? "reset" : "never";
  return named === false ? "never" : "started";
}

async function pointerNames(lease: Lease): Promise<boolean | null> {
  try {
    return readActive(await taskStateDirectory(lease.worktree))?.task === lease.task;
  } catch (error) {
    if (error instanceof Exit || isFileError(error)) return null;
    throw error;
  }
}

function recordStatus(lease: Lease): TaskStatus | null {
  try {
    const operation = `reading the record of task "${lease.task}"`;
    return readInTaskWorktree(lease.worktree, lease.task, operation, () => readRecord(lease.worktree, lease.task))
      .status;
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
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
      if (lease.interrupted) return "interrupted";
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
      if (lease.interrupted) return "interrupted";
      context.recovered.push({ detail: agentGoneDetail(agent.pgid), id, kind: "agent-gone" });
      return "gone";
  }
}

export function agentGoneDetail(pgid: number): string {
  return `the agent group ${pgid} ended before its run recorded how the turn ended`;
}

async function classify(context: RecoveryContext, lease: Lease, fate: AgentFate): Promise<Recovery> {
  const id = lease.task;
  const head = await revision(lease.worktree, "HEAD");
  if (head !== null && (await integratedAt(context, lease, head))) {
    context.recovered.push({ detail: `the commit ${head} is already on ${context.branch}`, id, kind: "cleaned-up" });
    write(context, lease, { agent: null });
    return { kind: "cleanup" };
  }
  const view = await taskView(lease.worktree, id);
  const { record } = view.task;
  if (record.status === DONE) {
    write(context, lease, { agent: null });
    const committed = head !== null && (await committedStatus(lease.worktree, head, id)) === DONE;
    if (committed) {
      write(context, lease, { state: "integration" });
      return { kind: "left", state: "integration" };
    }
    context.recovered.push({ detail: `committing the done task "${id}"`, id, kind: "committed" });
    return { kind: "mark", mark: "commit" };
  }
  if (record.status === "blocked") return left(context, lease, "blocked", record.question, "approval");
  if (record.status === "active" && isWaiting(record, view.stage ?? "")) {
    return left(context, lease, "waiting", null, "approval");
  }
  if (fate === "exited" && exitedTurn(view, lease.agent) === "recorded") {
    context.recovered.push({
      detail: "starting a new turn after the one whose result is recorded",
      id,
      kind: "turn-recorded",
    });
    return { kind: "mark", mark: "recorded" };
  }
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
  if (record.status !== "active") return { kind: "left", state: lease.state };
  if (await taskInputsChanged(lease.worktree, id)) {
    return left(context, lease, "waiting", contractReason(id), "contract");
  }
  if (!trustReady(lease.worktree)) {
    return left(context, lease, "waiting", untrustedReason(context.branch, lease.worktree), "config");
  }
  return { kind: "left", state: lease.state };
}

export function exitedTurn(view: TaskView, agent: LeaseAgent | null): "settle" | "recorded" {
  if (agent === null || agent.history === null) return "settle";
  const mark = { history: agent.history, lastFailureAt: agent.lastFailureAt };
  return recordedResult(view, mark) === null ? "settle" : "recorded";
}

async function integratedAt(context: RecoveryContext, lease: Lease, head: string): Promise<boolean> {
  const tip = await revision(context.root, branchRef(context.branch));
  if (tip === null || head === lease.fork || !(await ancestor(context.root, head, tip))) return false;
  return (await committedStatus(lease.worktree, head, lease.task)) === DONE;
}

function left(
  context: RecoveryContext,
  lease: Lease,
  state: LeaseState,
  reason: string | null,
  waitsFor: WaitsFor,
): Recovery {
  const action = personAction(lease, state, waitsFor);
  const kept = state === lease.state ? lease.reason : null;
  write(context, lease, { action, agent: null, reason: reason ?? kept, state });
  return { kind: "left", state };
}

async function rebaseInProgress(worktree: string): Promise<boolean> {
  for (const name of REBASE_DIRECTORIES) {
    if (existsSync(await gitPath(worktree, name, (cwd, args) => taskGit(cwd, args)))) return true;
  }
  return false;
}

function write(context: RecoveryContext, lease: Lease, fields: Partial<Lease>): void {
  updateLease(context.paths, lease.task, (current) => ({ ...current, ...fields, updated: context.clock() }));
}

function writeIfPossible(context: RecoveryContext, lease: Lease, fields: Partial<Lease>): void {
  try {
    write(context, lease, fields);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
  }
}
