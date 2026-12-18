import { existsSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { haltIfInterrupted } from "../interrupts";
import { ownerAlive } from "../process-identity";
import { interruptedLog } from "../run-ledger/totals";
import { readWorkerResult } from "../run-worker-process";
import { recoveryReason } from "./actions";
import { withinTask } from "./boundary";
import { dropKept, keptWorktree } from "./candidates";
import { type Adopted, cleanUpIntegrated, entryOf, type Queue, recordWithStage, saveReport, withStage } from "./drive";
import { reasonOf } from "./git";
import { keep } from "./kept";
import { listLeases, readLease } from "./lease";
import type { Lease } from "./lease-schema";
import { workerFiles } from "./paths";
import { ownLease, type Recovery, type RecoveryContext, recoverLease, sameOwner } from "./recovery";
import type { ReportTask } from "./report-schema";

export const ADOPTED_POLL_MS = 500;

const NOTHING_BUSY: ReadonlySet<string> = new Set();

export function recoveryContext(queue: Queue): RecoveryContext {
  return {
    branch: queue.branch,
    clock: queue.options.clock,
    config: queue.config,
    kept: queue.report.kept,
    location: queue.location,
    me: queue.me,
    paths: queue.paths,
    recovered: queue.report.recovered,
    root: queue.root,
  };
}

export async function recoverOne(queue: Queue, lease: Lease): Promise<void> {
  try {
    await recoverOwned(queue, lease);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    await haltIfInterrupted();
    queue.picked.add(lease.task);
    keep(queue.report, lease.worktree, recoveryReason(lease, reasonOf(error)));
    saveReport(queue);
  }
}

async function recoverOwned(queue: Queue, lease: Lease): Promise<void> {
  const owned = ownLease(queue.paths, lease.task, queue.me, queue.options.clock);
  if (owned.kind === "gone") return;
  if (owned.kind === "adopted") return adopt(queue, owned.lease, true);
  if (!sameOwner(lease, queue.me) && existsSync(lease.worktree)) {
    const log = interruptedLog(queue.paths, lease.run, lease.task);
    if (log !== null) queue.interrupted.set(lease.task, log);
  }
  await settleRecovered(queue, owned.lease);
}

export async function settleRecovered(queue: Queue, lease: Lease): Promise<Recovery> {
  const recovered = await recoverLease(recoveryContext(queue), lease);
  if (recovered.kind === "mark") queue.marks.set(lease.task, recovered.mark);
  if (recovered.kind === "cleanup") await cleanUpOrKeep(queue, lease);
  if (queue.notify.enabled) await announceRecovered(queue, lease, recovered);
  saveReport(queue);
  return recovered;
}

async function cleanUpOrKeep(queue: Queue, lease: Lease): Promise<void> {
  try {
    await cleanUpIntegrated(queue, lease);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    keep(queue.report, lease.worktree, `integrated, but ${reasonOf(error)}`);
  }
}

export function integratedEntry(queue: Queue, before: Lease): ReportTask {
  const after = readLease(queue.paths, before.task);
  const entry = entryOf(queue, after ?? before, null);
  const worktree = after === null ? null : before.worktree;
  return { ...entry, action: null, design: null, outcome: "integrated", reason: null, worktree };
}

async function announceRecovered(queue: Queue, before: Lease, recovered: Recovery): Promise<void> {
  if (recovered.kind === "cleanup") return queue.notify.taskEntered(await withStage(integratedEntry(queue, before)));
  const after = readLease(queue.paths, before.task);
  if (after === null) return;
  queue.notify.taskEntered(await withStage(entryOf(queue, after, null)));
}

export async function adoptLive(queue: Queue, busy: ReadonlySet<string> = NOTHING_BUSY): Promise<void> {
  for (const lease of listLeases(queue.paths)) {
    if (queue.adopted.has(lease.task) || busy.has(lease.task) || sameOwner(lease, queue.me)) continue;
    if (ownerAlive({ pid: lease.pid, start: lease.start })) await adopt(queue, lease, true);
  }
}

export async function endedAdoptions(queue: Queue): Promise<boolean> {
  let ended = false;
  for (const [id, owner] of [...queue.adopted]) {
    if (ownerAlive(owner)) continue;
    ended = true;
    await withinTask(queue, id, () => endAdoption(queue, id, owner));
  }
  return ended;
}

export async function awaitAdopted(queue: Queue): Promise<void> {
  while (!(await endedAdoptions(queue))) await Bun.sleep(ADOPTED_POLL_MS);
}

export async function adoptLease(queue: Queue, lease: Lease): Promise<void> {
  await adopt(queue, lease, true);
}

async function adopt(queue: Queue, lease: Lease, announce: boolean): Promise<void> {
  const id = lease.task;
  queue.adopted.set(id, { pid: lease.pid, run: lease.run, start: lease.start });
  queue.drivers.set(id, lease.run);
  const files = workerFiles(queue.paths, lease.run, id);
  if (existsSync(files.log)) queue.worker.set(id, { ...files, exitCode: null });
  else queue.worker.delete(id);
  if (announce) {
    queue.report.recovered.push({
      detail: `task "${id}" is driven by pid ${lease.pid}; ari waits for it to end, then takes the task back`,
      id,
      kind: "adopted",
    });
  }
  await recordWithStage(queue, entryOf(queue, lease, null));
}

async function endAdoption(queue: Queue, id: string, owner: Adopted): Promise<void> {
  queue.adopted.delete(id);
  const owned = ownLease(queue.paths, id, queue.me, queue.options.clock, (lease) =>
    sameOwner(lease, owner) && leftReport(queue, lease) ? { agent: null } : {},
  );
  if (owned.kind === "gone") return;
  if (owned.kind === "adopted") return adopt(queue, owned.lease, false);
  const recovered = await settleRecovered(queue, owned.lease);
  if (recovered.kind === "cleanup") return recordWithStage(queue, integratedEntry(queue, owned.lease));
  const after = readLease(queue.paths, id);
  if (after !== null) await recordWithStage(queue, entryOf(queue, after, null));
}

function leftReport(queue: Queue, lease: Lease): boolean {
  return readWorkerResult(workerFiles(queue.paths, lease.run, lease.task).result).kind === "report";
}

export async function recoverLeftovers(queue: Queue, busy: ReadonlySet<string>): Promise<void> {
  for (const lease of listLeases(queue.paths)) {
    if (queue.picked.has(lease.task) || busy.has(lease.task) || queue.adopted.has(lease.task)) continue;
    if (lease.state === "leftover" || keptWorktree(queue, lease)) {
      dropKept(queue, lease.worktree);
      await recoverOne(queue, lease);
    }
  }
}
