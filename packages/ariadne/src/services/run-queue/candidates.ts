import { existsSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { contractProblems } from "../../domain/contract";
import { startableTasks } from "../../domain/next";
import { isWaiting } from "../../domain/outcomes";
import { availablePacks } from "../../domain/packs";
import type { Footprint } from "../../domain/run-overlap";
import type { Task, TaskStatus } from "../../domain/types";
import { NO_TOTALS } from "../run-ledger/totals";
import { readActive } from "../store";
import { trustReady } from "./actions";
import { branchRef, movedBranch } from "./branch";
import { driveLease, type Queue, record, startNew } from "./drive";
import { revision, taskStateDirectory } from "./git";
import { listLeases } from "./lease";
import type { Lease, LeaseState } from "./lease-schema";
import { canonical } from "./paths";
import { listedWorktrees } from "./registrations";
import { isFileError, taskInputsChanged, taskView } from "./task-view";
import { readTip, type TipState } from "./tip";

export type Candidate = { id: string; slot: boolean; footprint: () => Promise<Footprint>; start: () => Promise<void> };

const DONE = "done";
const READY = "ready";
const RESUMED_STATES: readonly LeaseState[] = ["waiting", "blocked", "skipped"];
const UNREADABLE: Footprint = { lock: [], scope: ["**"] };
const NO_FOOTPRINT = async (): Promise<Footprint> => UNREADABLE;

export async function currentTip(queue: Queue): Promise<TipState | null> {
  const now = await revision(queue.root, branchRef(queue.branch));
  if (now !== queue.known.tip) {
    queue.ended = movedBranch(queue.paths, queue.branch, now ?? "nothing", queue.known.tip);
    return null;
  }
  queue.report.tip = queue.known.tip;
  return readTip(queue.root, queue.known.tip);
}

export async function candidates(queue: Queue, tip: TipState, busy: ReadonlySet<string>): Promise<Candidate[]> {
  const leases = listLeases(queue.paths).filter(
    (lease) => !keptWorktree(queue, lease) && !queue.adopted.has(lease.task) && !busy.has(lease.task),
  );
  const footprint = (lease: Lease) => () => footprintOf(tip, lease.task, lease.worktree);
  const list: Candidate[] = [];
  for (const [id, mark] of [...queue.marks]) {
    const lease = leases.find((candidate) => candidate.task === id);
    if (lease === undefined || queue.picked.has(id)) {
      queue.marks.delete(id);
      continue;
    }
    const start = (): Promise<void> => {
      queue.marks.delete(id);
      return driveLease(queue, lease, mark);
    };
    list.push({ footprint: footprint(lease), id, slot: mark !== "commit", start });
  }
  for (const lease of leases.filter((candidate) => RESUMED_STATES.includes(candidate.state))) {
    if (lease.state === "skipped" && queue.picked.has(lease.task)) continue;
    const status = await goesOn(lease);
    if (status === null) continue;
    const start = () => driveLease(queue, lease, null);
    list.push({ footprint: footprint(lease), id: lease.task, slot: status !== DONE, start });
  }
  for (const lease of leases.filter((candidate) => candidate.state === "integration")) {
    if (queue.picked.has(lease.task) || !(await integrationDue(queue, lease))) continue;
    list.push({ footprint: NO_FOOTPRINT, id: lease.task, slot: false, start: () => driveLease(queue, lease, null) });
  }
  list.push(...(await freshTasks(queue, tip)));
  for (const lease of leases.filter((candidate) => candidate.state === "unavailable")) {
    if (queue.picked.has(lease.task)) continue;
    list.push({ footprint: footprint(lease), id: lease.task, slot: true, start: () => driveLease(queue, lease, null) });
  }
  return list;
}

export function keptWorktree(queue: Queue, lease: Lease): boolean {
  return queue.report.kept.some((entry) => canonical(entry.worktree) === canonical(lease.worktree));
}

export function dropKept(queue: Queue, worktree: string): void {
  const index = queue.report.kept.findIndex((entry) => canonical(entry.worktree) === canonical(worktree));
  if (index !== -1) queue.report.kept.splice(index, 1);
}

export async function worktreeFootprint(worktree: string, id: string): Promise<Footprint> {
  try {
    return (await taskView(worktree, id)).task.contract;
  } catch (error) {
    if (error instanceof Exit) return UNREADABLE;
    throw error;
  }
}

async function footprintOf(tip: TipState, id: string, worktree: string): Promise<Footprint> {
  const atTip = tip.tasks.find((task) => task.contract.id === id);
  return atTip === undefined ? worktreeFootprint(worktree, id) : atTip.contract;
}

async function goesOn(lease: Lease): Promise<TaskStatus | null> {
  if (!existsSync(lease.worktree)) return null;
  try {
    const view = await taskView(lease.worktree, lease.task);
    const { record: current } = view.task;
    if (current.status === READY) return trustReady(lease.worktree) ? READY : null;
    if (current.status === DONE) return DONE;
    if (current.status !== "active" || isWaiting(current, view.stage ?? "")) return null;
    if (await taskInputsChanged(lease.worktree, lease.task)) return null;
    return trustReady(lease.worktree) ? current.status : null;
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

async function integrationDue(queue: Queue, lease: Lease): Promise<boolean> {
  if (lease.step !== "verify") return true;
  try {
    const tip = await revision(queue.root, branchRef(queue.branch));
    const head = await revision(lease.worktree, `refs/heads/${lease.branch}`);
    return tip !== lease.tip || head !== lease.commit;
  } catch (error) {
    if (error instanceof Exit) return true;
    throw error;
  }
}

async function freshTasks(queue: Queue, tip: TipState): Promise<Candidate[]> {
  const leased = new Set(listLeases(queue.paths).map((lease) => lease.task));
  const pointed = await pointedTasks(queue.root);
  const packs = availablePacks(tip.projectPacks);
  const ready = tip.tasks.filter(
    (task) =>
      task.record.status === READY &&
      !leased.has(task.contract.id) &&
      !pointed.has(task.contract.id) &&
      !queue.picked.has(task.contract.id),
  );
  return startableTasks(tip.tasks, ready).map((task) => {
    const problems = contractProblems(task.contract, packs);
    const id = task.contract.id;
    if (problems.length === 0) {
      return { footprint: async () => task.contract, id, slot: true, start: () => startNew(queue, task) };
    }
    return { footprint: NO_FOOTPRINT, id, slot: false, start: async () => skipInvalid(queue, task, problems) };
  });
}

function skipInvalid(queue: Queue, task: Task, problems: readonly string[]): void {
  queue.picked.add(task.contract.id);
  record(queue, {
    ...NO_TOTALS,
    action: null,
    branch: null,
    changed: false,
    commit: null,
    design: null,
    id: task.contract.id,
    outcome: "skipped",
    reason: `the contract has ${problems.length} problem(s): ${problems.join("; ")}`,
    stage: null,
    worker: null,
    worktree: null,
  });
}

async function pointedTasks(root: string): Promise<Set<string>> {
  const pointed = new Set<string>();
  for (const worktree of await listedWorktrees(root)) {
    try {
      const pointer = readActive(await taskStateDirectory(worktree));
      if (pointer !== null) pointed.add(pointer.task);
    } catch (error) {
      if (!(error instanceof Exit) && !isFileError(error)) throw error;
    }
  }
  return pointed;
}
