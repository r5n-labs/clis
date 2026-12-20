import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { Clock } from "./clock";
import { nextTimestampId } from "./ledger-files";
import {
  currentProcess,
  groupState,
  ownerAlive,
  type ProcessIdentity,
  startToken,
  stopProvenGroup,
} from "./process-identity";
import type { LoopHooks, RunResume } from "./run-loop";
import { holdCheckout } from "./run-owner";
import { leaseHooks, leaseOfWorktree } from "./run-queue/hooks";
import { readLease, storeLease, updateLease, withLeaseLock } from "./run-queue/lease";
import { type Lease, type LeaseAgent, NOT_INTERRUPTED } from "./run-queue/lease-schema";
import { RUN_IN_PROGRESS, RUN_IN_TASK_WORKTREE, type RunLock, readRunLock } from "./run-queue/lock";
import { type RunPaths, runPaths } from "./run-queue/paths";
import { exitedTurn, sameOwner } from "./run-queue/recovery";
import { showTask } from "./workflow";

export type LeaseHold = { task?: string; runId?: string; hooks?: LoopHooks; resume?: RunResume; unattended?: boolean };
export type HeldRun = { options: LeaseHold; release: () => void };

const NOTHING = (): void => undefined;

type Decision =
  | { kind: "worker"; run: string; slot: Pick<Lease, "agent" | "state"> | null }
  | { kind: "takeover"; run: string; slot: LeaseAgent | null; state: Lease["state"] };

export async function holdRun(root: string, requested: string | undefined, clock: Clock): Promise<HeldRun> {
  const paths = await runPaths(root);
  const found = leaseOfWorktree(paths, root);
  if (found !== null) return { options: await holdLease(paths, root, found.task, requested, clock), release: NOTHING };
  const { hooks, release, resume } = await holdCheckout(root, clock);
  const task = requested === undefined ? {} : { task: requested };
  return { options: { hooks, ...task, ...(resume === undefined ? {} : { resume }) }, release };
}

async function holdLease(
  paths: RunPaths,
  root: string,
  id: string,
  requested: string | undefined,
  clock: Clock,
): Promise<LeaseHold> {
  if (requested !== undefined && requested !== id) {
    throw new Exit(
      `This checkout is the task worktree of "${id}"; ari run here drives only that task`,
      "Run 'ari run' here, or 'ari run --task <id>' in another checkout",
      FAILURE_EXIT_CODE,
      { tag: RUN_IN_TASK_WORKTREE },
    );
  }
  const me = currentProcess();
  const decision = withLeaseLock(paths, id, () => decide(paths, id, me, clock));
  const hooks = leaseHooks(paths, id, clock);
  if (decision.kind === "worker") {
    const resume = decision.slot === null ? undefined : await resumeFromSlot(root, id, decision.slot);
    return { hooks, resume, runId: decision.run, task: id, unattended: true };
  }
  const resume = await takeoverResume(root, id, decision.slot, decision.state);
  updateLease(paths, id, (lease) => (sameOwner(lease, me) ? { ...lease, agent: null, updated: clock() } : lease));
  return { hooks, ...(resume === undefined ? {} : { resume }), runId: decision.run, task: id, unattended: true };
}

export async function resumeFromSlot(
  root: string,
  id: string,
  lease: Pick<Lease, "agent" | "state">,
): Promise<RunResume | undefined> {
  if (lease.agent === null) return lease.state === "running" ? "interrupted" : undefined;
  return lease.agent.exited ? exitedTurn(await showTask(root, id), lease.agent) : "gone";
}

function decide(paths: RunPaths, id: string, me: ProcessIdentity, clock: Clock): Decision {
  const lease = readLease(paths, id);
  if (lease === null) throw new Exit(`The run lease of task "${id}" disappeared`, "Run 'ari run' again");
  const lock = parentLock(paths, lease);
  if (lock !== null) {
    const slot = lease.run === lock.run ? null : { agent: lease.agent, state: lease.state };
    const owned = { agent: null, interrupted: NOT_INTERRUPTED, pid: me.pid, run: lock.run, start: me.start };
    storeLease(paths, { ...lease, ...owned, updated: clock() });
    return { kind: "worker", run: lock.run, slot };
  }
  if (!sameOwner(lease, me) && ownerAlive({ pid: lease.pid, start: lease.start })) {
    throw new Exit(
      `Another ari run (pid ${lease.pid}) is driving task "${id}" in this worktree`,
      "Wait for it, or run 'ari run --report' to follow it",
      FAILURE_EXIT_CODE,
      { tag: RUN_IN_PROGRESS },
    );
  }
  const slot = lease.agent;
  if (slot !== null && groupState(slot) === "members") {
    throw new Exit(
      `The agent group ${slot.pgid} of task "${id}" is still running`,
      "Wait for it to end, then run 'ari run' again",
      FAILURE_EXIT_CODE,
      { tag: RUN_IN_PROGRESS },
    );
  }
  const run = nextTimestampId(clock(), () => false);
  storeLease(paths, { ...lease, interrupted: NOT_INTERRUPTED, pid: me.pid, run, start: me.start, updated: clock() });
  return { kind: "takeover", run, slot, state: lease.state };
}

function parentLock(paths: RunPaths, lease: Lease): RunLock | null {
  const parent = process.ppid;
  if (lease.pid !== parent || lease.start !== startToken(parent)) return null;
  try {
    const lock = readRunLock(paths);
    return lock !== null && lock.pid === parent ? lock : null;
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

async function takeoverResume(
  root: string,
  id: string,
  slot: LeaseAgent | null,
  state: Lease["state"],
): Promise<RunResume | undefined> {
  if (slot === null) return resumeFromSlot(root, id, { agent: null, state });
  switch (groupState(slot)) {
    case "ours":
      await stopProvenGroup(slot);
      return "interrupted";
    case "empty":
      return slot.exited ? exitedTurn(await showTask(root, id), slot) : "gone";
    case "reused":
    case "members":
      return "gone";
  }
}
