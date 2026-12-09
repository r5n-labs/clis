import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import type { Clock } from "../clock";
import { groupState, ownerAlive, type ProcessIdentity, startToken } from "../process-identity";
import type { LoopHooks } from "../run-loop";
import { writeAtomically } from "../store";
import { readableLeases, readLease, updateLease, withLeaseLock } from "./lease";
import type { Lease } from "./lease-schema";
import { RUN_IN_PROGRESS } from "./lock";
import { canonical, leasePath, type RunPaths } from "./paths";

export function leaseHooks(paths: RunPaths, id: string, clock: Clock, log: string | null): LoopHooks {
  return {
    ...(log === null ? {} : { log }),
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
    onSpawn: (pid) => {
      const agent = { exited: false, pgid: pid, pid, since: clock(), start: startToken(pid) };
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

export function claimLease(paths: RunPaths, id: string, me: ProcessIdentity, run: string, clock: Clock): Lease | null {
  return withLeaseLock(paths, id, () => {
    const lease = readLease(paths, id);
    if (lease === null || drivenElsewhere(lease, me)) return null;
    if (lease.agent !== null && ["ours", "members"].includes(groupState(lease.agent))) return null;
    const claimed: Lease = { ...lease, pid: me.pid, run, start: me.start, updated: clock() };
    writeAtomically(leasePath(paths, id), stableStringify(claimed));
    return claimed;
  });
}

export function takeLease(paths: RunPaths, id: string, me: ProcessIdentity, run: string, clock: Clock): Lease {
  return withLeaseLock(paths, id, () => {
    const lease = readLease(paths, id);
    if (lease === null) throw new Exit(`The run lease of task "${id}" disappeared`, "Run 'ari run' again");
    if (drivenElsewhere(lease, me)) {
      throw new Exit(
        `Another ari run (pid ${lease.pid}) is driving task "${id}" in this worktree`,
        "Wait for it, or run 'ari run --report' to follow it",
        FAILURE_EXIT_CODE,
        { tag: RUN_IN_PROGRESS },
      );
    }
    const agent = lease.agent;
    if (agent !== null && ["ours", "members"].includes(groupState(agent))) {
      throw new Exit(
        `The agent group ${agent.pgid} of task "${id}" is still running`,
        "Wait for it to end, then run 'ari run' again",
        FAILURE_EXIT_CODE,
        { tag: RUN_IN_PROGRESS },
      );
    }
    const taken: Lease = { ...lease, pid: me.pid, run, start: me.start, updated: clock() };
    writeAtomically(leasePath(paths, id), stableStringify(taken));
    return taken;
  });
}
