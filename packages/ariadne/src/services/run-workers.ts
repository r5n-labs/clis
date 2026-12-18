import { existsSync } from "node:fs";
import { type Footprint, tasksConflict } from "../domain/run-overlap";
import { haltIfInterrupted, haltIfSignalled } from "./interrupts";
import {
  ADOPTED_POLL_MS,
  adoptLease,
  adoptLive,
  endedAdoptions,
  integratedEntry,
  recoverLeftovers,
  settleRecovered,
} from "./run-queue/adoption";
import { withinTask } from "./run-queue/boundary";
import { branchRef } from "./run-queue/branch";
import { type Candidate, candidates, currentTip, worktreeFootprint } from "./run-queue/candidates";
import { entryOf, type Queue, record, settleRun, stageOf, startRunning, workerFailure } from "./run-queue/drive";
import { revision } from "./run-queue/git";
import { readLease } from "./run-queue/lease";
import type { Lease, LeaseState } from "./run-queue/lease-schema";
import { ownLease, sameOwner } from "./run-queue/recovery";
import type { ReportTask } from "./run-queue/report-schema";
import {
  readWorkerResult,
  type StartedWorker,
  startWorker,
  stopWorkers,
  type WorkerResult,
} from "./run-worker-process";

export type WorkerPool = { size: number; running: Map<string, Running>; stop: () => Promise<void> };

type Running = StartedWorker & { id: string; footprint: Footprint };
type PoolEvent = { kind: "exit"; worker: Running } | { kind: "poll" };

const PREFIX = "ari run:";
const CRASHED_STATES: readonly LeaseState[] = ["running", "creating"];

export function workerPool(queue: Queue): WorkerPool {
  const running = new Map<string, Running>();
  const pool: WorkerPool = {
    running,
    size: queue.workers,
    stop: () => stopWorkers([...running.values()].map((worker) => worker.child)),
  };
  queue.loop = (current, lease) => startChild(current, pool, lease);
  return pool;
}

export async function runPool(queue: Queue, pool: WorkerPool): Promise<void> {
  for (;;) {
    await haltIfInterrupted();
    if (!stopping(queue)) await refill(queue, pool);
    if (pool.running.size === 0 && (queue.adopted.size === 0 || stopping(queue))) return;
    await queue.notify.flush();
    const event = await nextEvent(queue, pool);
    await haltIfSignalled(event.kind === "exit" ? await event.worker.child.exited : null);
    if (event.kind === "exit") await childExited(queue, pool, event.worker);
    else await endedAdoptions(queue);
  }
}

function stopping(queue: Queue): boolean {
  return queue.stopped || queue.ended !== null;
}

async function refill(queue: Queue, pool: WorkerPool): Promise<void> {
  for (;;) {
    if (stopping(queue)) return;
    const tip = await currentTip(queue);
    if (tip === null) return;
    const busy = new Set(pool.running.keys());
    await recoverLeftovers(queue, busy);
    adoptLive(queue, busy);
    if (!(await startOne(queue, pool, await candidates(queue, tip, busy)))) return;
    await haltIfInterrupted();
  }
}

async function startOne(queue: Queue, pool: WorkerPool, list: readonly Candidate[]): Promise<boolean> {
  const taken = [...pool.running.values()].map((worker) => worker.footprint);
  for (const id of queue.adopted.keys()) taken.push(await adoptedFootprint(queue, id));
  const passed: Footprint[] = [];
  for (const candidate of list) {
    if (!candidate.slot) {
      await withinTask(queue, candidate.id, candidate.start);
      announce(queue, candidate.id);
      await queue.notify.flush();
      return true;
    }
    if (taken.length >= pool.size) continue;
    const footprint = await candidate.footprint();
    if ([...taken, ...passed].some((other) => tasksConflict(footprint, other))) {
      passed.push(footprint);
      continue;
    }
    await withinTask(queue, candidate.id, candidate.start);
    if (!pool.running.has(candidate.id)) announce(queue, candidate.id);
    await queue.notify.flush();
    return true;
  }
  return false;
}

async function adoptedFootprint(queue: Queue, id: string): Promise<Footprint> {
  const lease = readLease(queue.paths, id);
  return worktreeFootprint(lease?.worktree ?? queue.root, id);
}

async function startChild(queue: Queue, pool: WorkerPool, lease: Lease): Promise<void> {
  const id = lease.task;
  if (!(await startRunning(queue, lease, {}))) return;
  const footprint = await worktreeFootprint(lease.worktree, id);
  await haltIfInterrupted();
  const { agent, model } = queue.options;
  const started = startWorker(queue.paths, queue.run, id, lease.worktree, {
    ...(agent === undefined ? {} : { agent }),
    ...(model === undefined ? {} : { model }),
  });
  pool.running.set(id, { ...started, footprint, id });
  queue.worker.set(id, { ...started.files, exitCode: null });
  const current = readLease(queue.paths, id) ?? lease;
  record(queue, { ...entryOf(queue, current, null), stage: await stageOf(lease.worktree, id) });
  process.stderr.write(`${PREFIX} ${id} started in ${lease.worktree}; its output is in ${started.files.log}\n`);
}

async function nextEvent(queue: Queue, pool: WorkerPool): Promise<PoolEvent> {
  const exits = [...pool.running.values()].map((worker) =>
    worker.child.exited.then((): PoolEvent => ({ kind: "exit", worker })),
  );
  const polls = queue.adopted.size === 0 ? [] : [Bun.sleep(ADOPTED_POLL_MS).then((): PoolEvent => ({ kind: "poll" }))];
  return Promise.race([...exits, ...polls]);
}

async function childExited(queue: Queue, pool: WorkerPool, worker: Running): Promise<void> {
  const { id } = worker;
  pool.running.delete(id);
  queue.worker.set(id, { ...worker.files, exitCode: worker.child.exitCode });
  const result = readWorkerResult(worker.files.result);
  await withinTask(queue, id, () => takeBack(queue, worker, result));
  announce(queue, id);
}

async function takeBack(queue: Queue, worker: Running, result: WorkerResult): Promise<void> {
  const owned = ownLease(queue.paths, worker.id, queue.me, queue.options.clock, (lease) =>
    result.kind === "report" && (sameOwner(lease, worker) || sameOwner(lease, queue.me)) ? { agent: null } : {},
  );
  if (owned.kind === "gone") return;
  if (owned.kind === "adopted") return adoptLease(queue, owned.lease);
  await settleChild(queue, owned.lease, worker, result);
}

async function settleChild(queue: Queue, lease: Lease, worker: Running, result: WorkerResult): Promise<void> {
  switch (result.kind) {
    case "report":
      return settleRun(queue, lease, result.report);
    case "error":
      return workerFailure(queue, lease, result.error);
    case "none":
      return crashed(queue, lease, worker);
  }
}

async function crashed(queue: Queue, lease: Lease, worker: Running): Promise<void> {
  const id = lease.task;
  const recovered = await settleRecovered(queue, lease);
  if (recovered.kind === "cleanup") return record(queue, integratedEntry(queue, lease));
  const current = readLease(queue.paths, id);
  if (current !== null && !CRASHED_STATES.includes(current.state)) {
    return record(queue, { ...entryOf(queue, current, null), stage: await stageOf(current.worktree, id) });
  }
  const code = worker.child.signalCode ?? String(worker.child.exitCode);
  const reason = `the worker for ${id} exited ${code} without a result; see ${worker.files.log}`;
  const entry = current === null ? await removedEntry(queue, lease) : entryOf(queue, current, null);
  record(queue, { ...entry, action: null, outcome: "skipped", reason });
}

async function removedEntry(queue: Queue, lease: Lease): Promise<ReportTask> {
  const branch = (await revision(queue.root, branchRef(lease.branch))) === null ? null : lease.branch;
  const worktree = existsSync(lease.worktree) ? lease.worktree : null;
  return { ...entryOf(queue, lease, null), branch, worktree };
}

function announce(queue: Queue, id: string): void {
  const entry = queue.report.tasks.find((task) => task.id === id);
  if (entry === undefined || entry.outcome === "running") return;
  process.stderr.write(`${PREFIX} ${id} ${entry.outcome}\n`);
}
