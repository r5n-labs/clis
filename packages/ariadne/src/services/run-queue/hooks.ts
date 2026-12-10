import { stableStringify } from "../../domain/json";
import type { Clock } from "../clock";
import { groupState, ownerAlive, type ProcessIdentity } from "../process-identity";
import type { LoopHooks } from "../run-loop";
import { writeAtomically } from "../store";
import { readableLeases, readLease, updateLease, withLeaseLock } from "./lease";
import type { Lease } from "./lease-schema";
import { canonical, leasePath, type RunPaths } from "./paths";

export function leaseHooks(paths: RunPaths, id: string, clock: Clock): LoopHooks {
  return {
    onExit: () => {
      updateLease(paths, id, (lease) => ({
        ...lease,
        agent: lease.agent === null ? null : { ...lease.agent, exited: true },
        updated: clock(),
      }));
    },
    onSettled: () => {
      updateLease(paths, id, (lease) => ({ ...lease, agent: null, updated: clock() }));
    },
    onSpawn: (group) => {
      const agent = { exited: false, pgid: group.pgid, pid: group.pid, since: clock(), start: group.start };
      updateLease(paths, id, (lease) => ({ ...lease, agent, updated: clock() }));
    },
  };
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
    const claimed: Lease = { ...lease, pid: me.pid, run: run ?? lease.run, start: me.start, updated: clock() };
    writeAtomically(leasePath(paths, id), stableStringify(claimed));
    return claimed;
  });
}
