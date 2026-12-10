import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { stableStringify } from "../domain/json";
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
import { leaseHooks, leaseOfWorktree } from "./run-queue/hooks";
import { readLease, updateLease, withLeaseLock } from "./run-queue/lease";
import type { Lease, LeaseAgent } from "./run-queue/lease-schema";
import { RUN_IN_PROGRESS, RUN_IN_TASK_WORKTREE, type RunLock, readRunLock } from "./run-queue/lock";
import { leasePath, type RunPaths, runPaths } from "./run-queue/paths";
import { sameOwner } from "./run-queue/recovery";
import { writeAtomically } from "./store";

export type LeaseHold = { task?: string; runId?: string; hooks?: LoopHooks; resume?: RunResume; unattended?: boolean };

type Decision =
  | { kind: "worker"; run: string; resume: RunResume | undefined }
  | { kind: "takeover"; run: string; slot: LeaseAgent | null; state: Lease["state"] };

export async function holdLease(root: string, requested: string | undefined, clock: Clock): Promise<LeaseHold> {
  const paths = await runPaths(root);
  const found = leaseOfWorktree(paths, root);
  if (found === null) return requested === undefined ? {} : { task: requested };
  const id = found.task;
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
    return { hooks, resume: decision.resume, runId: decision.run, task: id, unattended: true };
  }
  const resume = await takeoverResume(decision.slot, decision.state);
  updateLease(paths, id, (lease) => (sameOwner(lease, me) ? { ...lease, agent: null, updated: clock() } : lease));
  return { hooks, ...(resume === undefined ? {} : { resume }), runId: decision.run, task: id };
}

export function resumeFromSlot(lease: Pick<Lease, "agent" | "state">): RunResume | undefined {
  if (lease.agent === null) return lease.state === "running" ? "interrupted" : undefined;
  return lease.agent.exited ? "settle" : "gone";
}

function decide(paths: RunPaths, id: string, me: ProcessIdentity, clock: Clock): Decision {
  const lease = readLease(paths, id);
  if (lease === null) throw new Exit(`The run lease of task "${id}" disappeared`, "Run 'ari run' again");
  const lock = parentLock(paths, lease);
  if (lock !== null) {
    const resume = lease.run === lock.run ? undefined : resumeFromSlot(lease);
    store(paths, { ...lease, agent: null, pid: me.pid, run: lock.run, start: me.start, updated: clock() });
    return { kind: "worker", resume, run: lock.run };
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
  store(paths, { ...lease, pid: me.pid, run, start: me.start, updated: clock() });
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

async function takeoverResume(slot: LeaseAgent | null, state: Lease["state"]): Promise<RunResume | undefined> {
  if (slot === null) return resumeFromSlot({ agent: null, state });
  switch (groupState(slot)) {
    case "ours":
      await stopProvenGroup(slot);
      return "interrupted";
    case "empty":
      return slot.exited ? "settle" : "gone";
    case "reused":
    case "members":
      return "gone";
  }
}

function store(paths: RunPaths, lease: Lease): void {
  writeAtomically(leasePath(paths, lease.task), stableStringify(lease));
}
