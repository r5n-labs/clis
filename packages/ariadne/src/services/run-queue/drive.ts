import { existsSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { RUN_BLOCK_AUTHOR } from "../../domain/outcomes";
import { block } from "../../domain/record";
import type { AriConfig, Task } from "../../domain/types";
import type { Clock } from "../clock";
import { haltIfInterrupted } from "../interrupts";
import { committedRedaction } from "../privacy-guard";
import type { ProcessIdentity } from "../process-identity";
import { type LedgerTotals, NO_TOTALS, taskTotals } from "../run-ledger/totals";
import { type AgentOutput, type RunReport, type RunResume, runAgent } from "../run-loop";
import type { Notifier } from "../run-notify/notifier";
import { updateRecord } from "../store";
import { blockTask, FROZEN_GATES_CHANGED, startTask } from "../workflow";
import {
  contractReason,
  DRIVER_ENDED_CAUSE,
  DRIVER_STOPPED_CAUSE,
  INTERRUPTED_RUNS_BEFORE_BLOCK,
  personAction,
  SKIPPED_RUNS_BEFORE_BLOCK,
  skippedQuestion,
  skippedReason,
  trustReady,
  untrustedReason,
  type WaitsFor,
} from "./actions";
import { deleteRef, RUN_GIT_FAILED, reasonOf, revision, taskStateDirectory } from "./git";
import { claimLease, leaseHooks, UNCOUNTED } from "./hooks";
import { cleanUp, commitTask, type Integration, integrateTask, type StepFailure } from "./integrate";
import { keep, keepRefused } from "./kept";
import { readLease, removeLease, updateLease, writeLease } from "./lease";
import {
  LEASE_VERSION,
  type Lease,
  type LeaseState,
  NO_INTERRUPTED_RUNS,
  NO_SKIPPED_RUNS,
  NOT_INTERRUPTED,
} from "./lease-schema";
import type { Location } from "./location";
import type { RunPaths } from "./paths";
import type { Mark, Owner } from "./recovery";
import { upsertTask, writeReport } from "./report";
import type { ReportTask, RunQueueReport, TaskOutcome, WorkerEntry } from "./report-schema";
import { restoreSetupOutput, type SetupSnapshot, setupSnapshot } from "./setup-cleanup";
import { inTaskWorktree, taskInputsChanged, taskView } from "./task-view";
import {
  addWorktree,
  carryFiles,
  carryTrust,
  existingTaskBranch,
  removeWorktree,
  runSetup,
  taskBranch,
  type WorktreeContext,
  worktreePath,
} from "./worktree";

export type QueueOptions = { agent?: string; model?: string; output: AgentOutput; clock: Clock; workers?: number };
export type LoopRunner = (queue: Queue, lease: Lease, resume: RunResume | undefined) => Promise<void>;
export type Adopted = Owner & { run: string };
export type RunEnding = Pick<RunReport, "outcome" | "reason" | "waitsFor">;
export type Queue = {
  root: string;
  paths: RunPaths;
  config: AriConfig;
  location: Location;
  branch: string;
  run: string;
  me: ProcessIdentity;
  options: QueueOptions;
  report: RunQueueReport;
  known: { tip: string };
  picked: Set<string>;
  driving: Set<string>;
  marks: Map<string, Mark>;
  unavailable: Map<string, string>;
  interrupted: Map<string, string>;
  stopped: boolean;
  current: string | null;
  ended: Exit | null;
  workers: number;
  worker: Map<string, WorkerEntry>;
  adopted: Map<string, Adopted>;
  drivers: Map<string, string>;
  loop: LoopRunner;
  notify: Notifier;
};

type Bound = {
  cause: string;
  limit: number;
  runs: (lease: Lease) => number;
  counted: (runs: number) => Partial<Lease>;
};

export const UNAVAILABLE_RUNS_BEFORE_BLOCK = 2;
export const UNAVAILABLE_TASKS_BEFORE_STOP = 2;

const CONFIG_NOT_TRUSTED = "ConfigNotTrusted";
const AGENT_START_FAILED = "AgentStartFailed";
const DESIGN_DIRECTORY = ".ari/designs";
const COUNTED_MARKS: readonly Mark[] = ["interrupted", "gone"];
const COUNTED_STATES: readonly LeaseState[] = ["running", "leftover"];
const NO_AGENT: Partial<Lease> = { agent: null };
const ENDED: Bound = {
  cause: DRIVER_ENDED_CAUSE,
  counted: (skippedRuns) => ({ skippedRuns }),
  limit: SKIPPED_RUNS_BEFORE_BLOCK,
  runs: (lease) => lease.skippedRuns,
};
const STOPPED: Bound = {
  cause: DRIVER_STOPPED_CAUSE,
  counted: (interruptedRuns) => ({ interruptedRuns }),
  limit: INTERRUPTED_RUNS_BEFORE_BLOCK,
  runs: (lease) => lease.interruptedRuns,
};
const OUTCOMES: Record<LeaseState, TaskOutcome> = {
  blocked: "blocked",
  creating: "running",
  integration: "integration",
  leftover: "leftover",
  running: "running",
  skipped: "skipped",
  unavailable: "unavailable",
  waiting: "waiting",
};

export function worktreeContext(queue: Queue): WorktreeContext {
  return { branch: queue.branch, config: queue.config, location: queue.location, root: queue.root };
}

export function integration(queue: Queue): Integration {
  return {
    ...worktreeContext(queue),
    known: queue.known,
    mark: (id, fields) => patch(queue, id, fields),
    paths: queue.paths,
    run: queue.run,
  };
}

export function saveReport(queue: Queue): void {
  writeReport(queue.paths, queue.report);
}

export async function startNew(queue: Queue, task: Task): Promise<void> {
  const id = task.contract.id;
  const context = worktreeContext(queue);
  queue.picked.add(id);
  const skip = (reason: string): void => record(queue, bare(id, "skipped", reason));
  const branchProblem = await existingTaskBranch(context, id, queue.known.tip);
  if (branchProblem !== null) return skip(branchProblem);
  const worktree = worktreePath(context, id);
  if (existsSync(worktree)) return skip(`${worktree} already exists and no run lease names it`);
  const lease = writeLease(queue.paths, freshLease(queue, id, worktree));
  record(queue, entryOf(queue, lease, null));
  try {
    await addWorktree(context, id, queue.known.tip);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    removeLease(queue.paths, id);
    return skip(reasonOf(error));
  }
  const carried = await carryInto(context, worktree);
  if (carried.problem !== null) return discard(queue, lease, carried.problem, null);
  if (carried.trust === "waiting") return waitForTrust(queue, lease);
  await prepareAndRun(queue, lease);
}

export async function driveLease(queue: Queue, lease: Lease, mark: Mark | null): Promise<void> {
  queue.picked.add(lease.task);
  const resumes = mark !== null && mark !== "commit" && queue.workers > 1;
  const claimed = claimLease(queue.paths, lease.task, queue.me, resumes ? null : queue.run, queue.options.clock);
  if (claimed === null) {
    const current = readLease(queue.paths, lease.task);
    if (current !== null) keep(queue.report, current.worktree, `task "${lease.task}" is driven by pid ${current.pid}`);
    return saveReport(queue);
  }
  if (mark === "commit" || lease.state === "integration") return integrateLease(queue, claimed);
  if (mark !== null && (await boundReached(queue, claimed, mark))) return;
  if (mark !== null) return queue.loop(queue, claimed, mark);
  const { record } = (await taskView(lease.worktree, lease.task)).task;
  if (record.status === "ready") {
    if (!trustReady(lease.worktree)) return waitForTrust(queue, claimed);
    return prepareAndRun(queue, claimed);
  }
  if (record.status === "done") return integrateLease(queue, claimed);
  return queue.loop(queue, claimed, undefined);
}

export function entryOf(queue: Queue, lease: Lease, changed: boolean | null): ReportTask {
  const outcome = OUTCOMES[lease.state];
  return {
    ...totalsOf(queue, lease.task, outcome === "unavailable"),
    action: lease.action,
    branch: lease.branch,
    changed: changed ?? false,
    commit: lease.commit,
    design: designOf(lease),
    id: lease.task,
    outcome,
    reason: lease.reason,
    stage: null,
    worker: queue.worker.get(lease.task) ?? null,
    worktree: lease.worktree,
  };
}

export function totalsOf(queue: Queue, id: string, unavailable: boolean): LedgerTotals {
  const run = queue.drivers.get(id) ?? queue.run;
  return { ...taskTotals(queue.paths, run, id, unavailable), interruptedLog: queue.interrupted.get(id) ?? null };
}

function refreshTotals(queue: Queue, id: string): void {
  const entry = queue.report.tasks.find((task) => task.id === id);
  if (entry === undefined) return;
  record(queue, { ...entry, ...totalsOf(queue, id, entry.outcome === "unavailable") });
}

export async function stageOf(worktree: string, id: string): Promise<string | null> {
  if (!existsSync(worktree)) return null;
  try {
    return (await taskView(worktree, id)).stage;
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

export function record(queue: Queue, entry: ReportTask): void {
  queue.notify.taskEntered(entry);
  upsertTask(queue.report, entry);
  saveReport(queue);
}

export async function withStage(entry: ReportTask): Promise<ReportTask> {
  return { ...entry, stage: entry.worktree === null ? null : await stageOf(entry.worktree, entry.id) };
}

export async function recordWithStage(queue: Queue, entry: ReportTask): Promise<void> {
  record(queue, await withStage(entry));
}

export function patch(queue: Queue, id: string, fields: Partial<Lease>): Lease {
  const updated = updateLease(queue.paths, id, (lease) => ({ ...lease, ...fields, updated: queue.options.clock() }));
  if (updated === null) throw new Exit(`The run lease of task "${id}" disappeared`, "Run 'ari run --all' again");
  return updated;
}

async function prepareAndRun(queue: Queue, lease: Lease): Promise<void> {
  const context = worktreeContext(queue);
  const before = await setupSnapshot(lease.worktree);
  try {
    const setup = await runSetup(context, lease.worktree);
    if (setup !== null) return discard(queue, lease, setup, before);
    await inTaskWorktree(lease.worktree, lease.task, `starting task "${lease.task}"`, () =>
      startTask(lease.worktree, lease.task, { clock: queue.options.clock }),
    );
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return discard(queue, lease, reasonOf(error), before);
  }
  await queue.loop(queue, lease, undefined);
}

export async function startRunning(queue: Queue, lease: Lease, fields: Partial<Lease>): Promise<boolean> {
  const id = lease.task;
  queue.drivers.delete(id);
  const running = patch(queue, id, {
    action: null,
    interrupted: NOT_INTERRUPTED,
    reason: null,
    state: "running",
    step: null,
    ...fields,
  });
  await recordWithStage(queue, entryOf(queue, running, null));
  if (await taskInputsChanged(lease.worktree, id)) {
    await settleState(queue, id, "waiting", contractReason(id), "contract");
    return false;
  }
  queue.notify.taskStarted(id);
  return true;
}

export async function runLoop(queue: Queue, lease: Lease, resume: RunResume | undefined): Promise<void> {
  const id = lease.task;
  queue.current = id;
  queue.worker.delete(id);
  if (!(await startRunning(queue, lease, { agent: null }))) {
    queue.current = null;
    return;
  }
  const hooks = leaseHooks(queue.paths, id, queue.options.clock);
  let result: RunReport;
  try {
    result = await inTaskWorktree(lease.worktree, id, `the agent loop of task "${id}"`, () =>
      runAgent(lease.worktree, {
        agent: queue.options.agent,
        clock: queue.options.clock,
        hooks: {
          ...hooks,
          onSettled: (settled) => {
            hooks.onSettled?.(settled);
            refreshTotals(queue, id);
          },
        },
        model: queue.options.model,
        output: queue.options.output,
        resume,
        runId: queue.run,
        task: id,
        unattended: true,
      }),
    );
  } catch (error) {
    patch(queue, id, { agent: null });
    queue.current = null;
    if (!(error instanceof Exit)) throw error;
    return loopFailure(queue, id, error);
  }
  patch(queue, id, { agent: null });
  queue.current = null;
  return settleRun(queue, lease, result);
}

export async function settleRun(queue: Queue, lease: Lease, result: RunEnding): Promise<void> {
  const id = lease.task;
  switch (result.outcome) {
    case "done":
      patch(queue, id, { ...UNCOUNTED, unavailableRuns: 0 });
      return integrateLease(queue, readLease(queue.paths, id) ?? lease);
    case "blocked":
      return settleState(queue, id, "blocked", result.reason, "approval");
    case "waiting":
      return settleState(queue, id, "waiting", result.reason, result.waitsFor ?? "approval");
    case "unavailable": {
      const { log } = taskTotals(queue.paths, queue.run, id, true);
      const cause = result.reason ?? "no agent gave a result";
      return unavailable(queue, id, log === null ? cause : `${cause}; the agent's output is in ${log}`);
    }
  }
}

export async function workerFailure(queue: Queue, lease: Lease, error: Exit): Promise<void> {
  await haltIfInterrupted();
  if (error._tag === CONFIG_NOT_TRUSTED || error._tag === AGENT_START_FAILED)
    return loopFailure(queue, lease.task, error);
  if (await inputsChanged(lease)) return settleState(queue, lease.task, "waiting", reasonOf(error), "contract");
  return skipLoop(queue, lease.task, reasonOf(error));
}

async function inputsChanged(lease: Lease): Promise<boolean> {
  try {
    return await taskInputsChanged(lease.worktree, lease.task);
  } catch (error) {
    if (error instanceof Exit) return false;
    throw error;
  }
}

async function loopFailure(queue: Queue, id: string, error: Exit): Promise<void> {
  await haltIfInterrupted();
  if (error._tag === CONFIG_NOT_TRUSTED) return settleState(queue, id, "waiting", reasonOf(error), "config");
  if (error._tag === FROZEN_GATES_CHANGED) return settleState(queue, id, "waiting", reasonOf(error), "contract");
  if (error._tag === AGENT_START_FAILED) {
    const reason = reasonOf(error);
    const updated = patch(queue, id, { ...UNCOUNTED, action: null, reason, state: "unavailable" });
    await recordWithStage(queue, entryOf(queue, updated, null));
    queue.stopped = true;
    queue.report.reason = reason;
    return;
  }
  return skipLoop(queue, id, reasonOf(error));
}

async function boundReached(queue: Queue, lease: Lease, mark: Mark): Promise<boolean> {
  if (!COUNTED_MARKS.includes(mark) || !COUNTED_STATES.includes(lease.state)) return false;
  const bound = lease.interrupted ? STOPPED : ENDED;
  const runs = bound.runs(lease) + 1;
  if (runs < bound.limit) {
    patch(queue, lease.task, bound.counted(runs));
    return false;
  }
  await blockOrSkip(queue, lease, bound, NO_AGENT);
  return true;
}

async function skipLoop(queue: Queue, id: string, cause: string): Promise<void> {
  await blockOrSkip(queue, readLease(queue.paths, id) as Lease, { ...ENDED, cause }, {});
}

async function blockOrSkip(queue: Queue, lease: Lease, bound: Bound, fields: Partial<Lease>): Promise<void> {
  await haltIfInterrupted();
  const id = lease.task;
  const runs = bound.runs(lease) + 1;
  if (runs >= bound.limit) {
    const question = skippedQuestion(id, runs, bound.cause, lease.worktree);
    if (await blockRecord(queue, lease, question)) {
      return settleState(queue, id, "blocked", question, "approval", fields);
    }
  }
  const reason = skippedReason(bound.cause, lease.worktree);
  const skipped = patch(queue, id, { ...fields, ...bound.counted(runs), action: null, reason, state: "skipped" });
  await recordWithStage(queue, entryOf(queue, skipped, null));
}

async function blockRecord(queue: Queue, lease: Lease, question: string): Promise<boolean> {
  try {
    const state = await taskStateDirectory(lease.worktree);
    const redact = await inTaskWorktree(lease.worktree, lease.task, `blocking task "${lease.task}"`, () =>
      committedRedaction(lease.worktree),
    );
    const at = queue.options.clock();
    updateRecord(lease.worktree, state, lease.task, (current) =>
      block(current, question, at, RUN_BLOCK_AUTHOR, redact),
    );
    return true;
  } catch (error) {
    if (error instanceof Exit) return false;
    throw error;
  }
}

async function unavailable(queue: Queue, id: string, cause: string): Promise<void> {
  await haltIfInterrupted();
  const lease = readLease(queue.paths, id) as Lease;
  const runs = lease.unavailableRuns + 1;
  queue.unavailable.set(id, cause);
  const widespread = queue.unavailable.size >= UNAVAILABLE_TASKS_BEFORE_STOP;
  if (!widespread && runs >= UNAVAILABLE_RUNS_BEFORE_BLOCK) {
    const question = `Task "${id}" ended unavailable in ${runs} runs in a row (${cause}). Answer once the cause is fixed, and 'ari run --all' tries it again.`;
    await inTaskWorktree(lease.worktree, id, `blocking task "${id}"`, () =>
      blockTask(lease.worktree, id, question, { byRun: true, clock: queue.options.clock }),
    );
    patch(queue, id, { unavailableRuns: 0 });
    return settleState(queue, id, "blocked", question, "approval");
  }
  const updated = patch(queue, id, {
    ...UNCOUNTED,
    action: null,
    reason: cause,
    state: "unavailable",
    unavailableRuns: runs,
  });
  await recordWithStage(queue, entryOf(queue, updated, null));
  if (!widespread) return;
  queue.stopped = true;
  queue.report.reason = `Two tasks ended unavailable in this run, so the cause is likely not task-specific: ${[...queue.unavailable].map(([task, reason]) => `${task}: ${reason}`).join("; ")}`;
}

async function settleState(
  queue: Queue,
  id: string,
  state: LeaseState,
  reason: string | null,
  waitsFor: WaitsFor,
  fields: Partial<Lease> = {},
): Promise<void> {
  const lease = readLease(queue.paths, id) as Lease;
  const action = personAction(lease, state, waitsFor);
  const updated = patch(queue, id, { ...fields, ...UNCOUNTED, action, reason, state, unavailableRuns: 0 });
  await recordWithStage(queue, entryOf(queue, updated, null));
}

async function waitForTrust(queue: Queue, lease: Lease): Promise<void> {
  const reason = untrustedReason(queue.branch, lease.worktree);
  const action = personAction(lease, "waiting", "config");
  const updated = patch(queue, lease.task, { action, reason, state: "waiting" });
  await recordWithStage(queue, entryOf(queue, updated, null));
}

async function integrateLease(queue: Queue, lease: Lease): Promise<void> {
  const id = lease.task;
  const context = integration(queue);
  const { contract } = (await taskView(lease.worktree, id)).task;
  const reverify = lease.step === "verify";
  const ref = { fork: lease.fork, id, pack: contract.pack, reverify, title: contract.title, worktree: lease.worktree };
  patch(queue, id, { action: null, reason: null, state: "integration", step: "commit" });
  const committed = await gitFailureAsStep(queue, id, () => commitTask(context, ref));
  if (committed.failed) return integrationFailure(queue, id, committed);
  patch(queue, id, { commit: committed.commit, tip: queue.known.tip });
  const integrated = await gitFailureAsStep(queue, id, () => integrateTask(context, ref));
  if (integrated.failed) return integrationFailure(queue, id, integrated);
  const done = patch(queue, id, { commit: integrated.commit, fork: integrated.fork, step: null, tip: integrated.tip });
  const cleaned = await cleanUp(context, id, lease.worktree);
  const entry = {
    ...entryOf(queue, done, integrated.changed),
    action: null,
    outcome: "integrated" as const,
    reason: null,
  };
  if (cleaned.kept !== null) {
    await keepIntegrated(queue, lease, cleaned.kept);
    return recordWithStage(queue, entry);
  }
  removeLease(queue.paths, id);
  await recordWithStage(queue, { ...entry, worktree: null });
}

export async function cleanUpIntegrated(queue: Queue, lease: Lease): Promise<void> {
  const cleaned = await cleanUp(integration(queue), lease.task, lease.worktree);
  if (cleaned.kept !== null) return keepIntegrated(queue, lease, cleaned.kept);
  removeLease(queue.paths, lease.task);
}

async function keepIntegrated(queue: Queue, lease: Lease, refusal: string): Promise<void> {
  const reason = `integrated, but ${refusal}`;
  patch(queue, lease.task, { action: null, agent: null, reason, state: "integration", step: null });
  await keepRefused({ kept: queue.report.kept, root: queue.root }, lease.worktree, refusal);
}

async function gitFailureAsStep<T>(queue: Queue, id: string, step: () => Promise<T | StepFailure>) {
  try {
    return await step();
  } catch (error) {
    if (!(error instanceof Exit) || error._tag !== RUN_GIT_FAILED) throw error;
    const current = readLease(queue.paths, id)?.step ?? "commit";
    const failure: StepFailure = { ends: null, failed: true, reason: reasonOf(error), retry: true, step: current };
    return failure;
  }
}

async function carryInto(context: WorktreeContext, worktree: string) {
  try {
    const problem = await carryFiles(context, worktree);
    if (problem !== null) return { problem, trust: null };
    return { problem: null, trust: carryTrust(context, worktree) };
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return { problem: reasonOf(error), trust: null };
  }
}

async function integrationFailure(queue: Queue, id: string, failure: StepFailure): Promise<void> {
  await haltIfInterrupted();
  const head = await revision(readLease(queue.paths, id)?.worktree ?? queue.root, "HEAD");
  const updated = patch(queue, id, {
    action: null,
    commit: head,
    reason: failure.reason,
    state: "integration",
    step: failure.step,
    tip: failure.retry ? null : queue.known.tip,
  });
  await recordWithStage(queue, entryOf(queue, updated, null));
  if (failure.ends === null) return;
  queue.ended = failure.ends;
}

async function discard(queue: Queue, lease: Lease, reason: string, before: SetupSnapshot | null): Promise<void> {
  await haltIfInterrupted();
  const problem = before === null ? null : await restoreSetupOutput(lease.worktree, before);
  const cause = problem === null ? reason : `${reason}; ${problem}`;
  const removal = await removeWorktree(queue.root, lease.worktree);
  if (!removal.removed) {
    const kept = patch(queue, lease.task, { action: null, reason: cause, state: "skipped" });
    await keepRefused({ kept: queue.report.kept, root: queue.root }, lease.worktree, removal.reason);
    return recordWithStage(queue, entryOf(queue, kept, null));
  }
  const ref = `refs/heads/${taskBranch(lease.task)}`;
  if ((await revision(queue.root, ref)) === lease.fork) await deleteRef(queue.root, ref, lease.fork);
  removeLease(queue.paths, lease.task);
  record(queue, bare(lease.task, "skipped", cause));
}

function freshLease(queue: Queue, id: string, worktree: string): Lease {
  return {
    action: null,
    agent: null,
    branch: taskBranch(id),
    commit: null,
    fork: queue.known.tip,
    interrupted: NOT_INTERRUPTED,
    interruptedRuns: NO_INTERRUPTED_RUNS,
    pid: queue.me.pid,
    reason: null,
    run: queue.run,
    skippedRuns: NO_SKIPPED_RUNS,
    start: queue.me.start,
    state: "creating",
    step: null,
    task: id,
    tip: null,
    unavailableRuns: 0,
    updated: queue.options.clock(),
    version: LEASE_VERSION,
    worktree,
  };
}

export function bare(id: string, outcome: TaskOutcome, reason: string | null): ReportTask {
  return {
    ...NO_TOTALS,
    action: null,
    branch: null,
    changed: false,
    commit: null,
    design: null,
    id,
    outcome,
    reason,
    stage: null,
    worker: null,
    worktree: null,
  };
}

function designOf(lease: Lease): string | null {
  if (lease.action === null || lease.action.command !== `ari approve ${lease.task}`) return null;
  const design = `${DESIGN_DIRECTORY}/${lease.task}.md`;
  return existsSync(join(lease.worktree, design)) ? design : null;
}
