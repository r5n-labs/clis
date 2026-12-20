import { Exit } from "@r5n/cli-core";
import type { Clock } from "../clock";
import { reportCleanupFailure } from "../interrupts";
import { groupState, ownerAlive, type ProcessIdentity } from "../process-identity";
import type { LoopHooks } from "../run-loop";
import { reasonOf } from "./git";
import { readableLeases, readLease, storeLease, updateLease, withLeaseLock } from "./lease";
import { type Lease, type LeaseAgent, NO_INTERRUPTED_RUNS, NO_SKIPPED_RUNS } from "./lease-schema";
import { canonical, type RunPaths } from "./paths";

export const UNCOUNTED: Pick<Lease, "interruptedRuns" | "skippedRuns"> = {
  interruptedRuns: NO_INTERRUPTED_RUNS,
  skippedRuns: NO_SKIPPED_RUNS,
};

export function leaseHooks(paths: RunPaths, id: string, clock: Clock): LoopHooks {
  return {
    onExit: () => {
      updateLease(paths, id, (lease) => ({
        ...lease,
        agent: lease.agent === null ? null : { ...lease.agent, exited: true },
        updated: clock(),
      }));
    },
    onInterrupt: () => markInterrupted(paths, id, clock),
    onSettled: (settled) => {
      updateLease(paths, id, (lease) => ({ ...lease, ...(settled ? UNCOUNTED : {}), agent: null, updated: clock() }));
    },
    onSpawn: (group, mark) => {
      const agent: LeaseAgent = {
        exited: false,
        history: mark.history,
        lastFailureAt: mark.lastFailureAt,
        pgid: group.pgid,
        pid: group.pid,
        since: clock(),
        start: group.start,
      };
      updateLease(paths, id, (lease) => ({ ...lease, agent, updated: clock() }));
    },
  };
}

export function markInterrupted(paths: RunPaths, id: string, clock: Clock): void {
  try {
    updateLease(paths, id, (lease) => ({
      ...lease,
      interrupted: true,
      skippedRuns: NO_SKIPPED_RUNS,
      updated: clock(),
    }));
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    reportCleanupFailure(`recording the interrupt in the run lease of task "${id}" failed: ${reasonOf(error)}`);
  }
}

export function leaseOfWorktree(paths: RunPaths, root: string): Lease | null {
  const here = canonical(root);
  return readableLeases(paths).find((lease) => canonical(lease.worktree) === here) ?? null;
}

export function drivenElsewhere(lease: Lease, me: ProcessIdentity): boolean {
  const self = lease.pid === me.pid && lease.start === me.start;
  return !self && ownerAlive({ pid: lease.pid, start: lease.start });
}

export function claimLease(
  paths: RunPaths,
  id: string,
  me: ProcessIdentity,
  run: string | null,
  clock: Clock,
): Lease | null {
  return withLeaseLock(paths, id, () => {
    const lease = readLease(paths, id);
    if (lease === null || drivenElsewhere(lease, me)) return null;
    if (lease.agent !== null && ["ours", "members"].includes(groupState(lease.agent))) return null;
    return storeLease(paths, { ...lease, pid: me.pid, run: run ?? lease.run, start: me.start, updated: clock() });
  });
}
