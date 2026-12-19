import { Exit, errorMessage } from "@r5n/cli-core";
import { answerCommand, startCommand } from "../domain/commands";
import {
  holdsWaitingResult,
  isWaiting,
  notesSinceWait,
  unavailableProblems,
  waitingInstruction,
} from "../domain/outcomes";
import { resolvePack } from "../domain/packs";
import type { AgentRef, AriConfig, Stage, TaskRecord } from "../domain/types";
import { type AgentInvocation, selectAgent } from "./agent-process";
import { type Clock, systemClock } from "./clock";
import { nextTimestampId } from "./ledger-files";
import { treeHash } from "./repo";
import { type Ledger, recordSettled, runLedger } from "./run-ledger/ledger";
import { pruneRunFiles } from "./run-ledger/retention";
import { turnsFileExists } from "./run-ledger/turns";
import type { SettledOutcome } from "./run-ledger/turns-schema";
import { insideRun } from "./run-marker";
import type { PromptLead, StageAttempt } from "./run-prompt";
import { runPaths } from "./run-queue/paths";
import {
  type AgentOutput,
  type AgentTurn,
  agentTurn,
  failingKinds,
  type Settler,
  type StageSettle,
  settleOrFrozen,
  type TurnHooks,
} from "./run-turn";
import { type SleepReport, sleep } from "./sleep";
import { snapshotAutomatically } from "./snapshots/save";
import { listProjectPacks, RECORD_GLOB, readConfig } from "./store";
import { requireTrustedConfig } from "./trust/guard";
import {
  type CompletionOptions,
  completeStage,
  frozenInputsChanged,
  next,
  type StageCompletion,
  showTask,
  startTask,
} from "./workflow";

export type { AgentOutput, AgentTurn, StageSettle } from "./run-turn";
export type RunResume = "interrupted" | "settle" | "gone";
export type LoopHooks = TurnHooks & { onSettled?: () => void };
export type RunOptions = {
  agent?: string;
  model?: string;
  task?: string;
  output?: AgentOutput;
  clock?: Clock;
  runId?: string;
  hooks?: LoopHooks;
  resume?: RunResume;
  unattended?: boolean;
};
export type FinishOptions = CompletionOptions & { sleep?: boolean };
export type RunOutcome = "done" | "blocked" | "waiting" | "unavailable";
export type WaitsFor = "approval" | "contract";
export type RunReport = {
  task: string;
  agent: string | null;
  outcome: RunOutcome;
  waitsFor: WaitsFor | null;
  reason: string | null;
  settles: StageSettle[];
  turns: AgentTurn[];
};
export type FinishedStage = StageCompletion & {
  sleep: SleepReport | null;
  snapshot: string | null;
  warnings: string[];
};

type RunEnding = Pick<RunReport, "outcome" | "reason" | "waitsFor">;
type RunnableTask = { id: string; claim: boolean };
type SleepAfterDone = { report: SleepReport | null; warning: string | null };
type Pending = { lead: PromptLead; resettle: string | null };
type Progress = { ending: RunEnding | null; pending: Pending };
type Session = {
  root: string;
  id: string;
  config: AriConfig;
  clock: Clock;
  faults: number;
  settle: Settler;
  ledger: Ledger;
};
type SettleRecord = {
  turn: number | null;
  stage: string;
  outcome: SettledOutcome;
  attempt: StageAttempt | null;
  failing: string[];
  gates: boolean;
  reviews: number;
};

const MS_PER_SECOND = 1000;
const NO_SLEEP = { report: null, warning: null };
const NO_SNAPSHOT = { id: null, warning: null };
const FRESH: Pending = { lead: { kind: "none" }, resettle: null };
const INTERRUPTED: Pending = { lead: { kind: "interrupted" }, resettle: null };

export async function finishStage(root: string, options: FinishOptions = {}): Promise<FinishedStage> {
  const completion = await completeStage(root, options);
  const id = completion.task.contract.id;
  const sleeps = completion.outcome === "done" && options.sleep !== false && !insideRun();
  const consolidated = sleeps ? await sleepAfterDone(root, id) : NO_SLEEP;
  const saved =
    completion.outcome === "advanced" ? await snapshotAutomatically(root, id, "stage", options) : NO_SNAPSHOT;
  const warnings = [consolidated.warning, ...(consolidated.report?.warnings ?? []), saved.warning].filter(
    (warning) => warning !== null,
  );
  return { ...completion, sleep: consolidated.report, snapshot: saved.id, warnings };
}

async function sleepAfterDone(root: string, id: string): Promise<SleepAfterDone> {
  try {
    return { report: await sleep(root), warning: null };
  } catch (error) {
    return {
      report: null,
      warning: `ari could not run the sleep pass after task "${id}" was done (${errorMessage(error)}); Run 'ari memory --sleep' to see the failure`,
    };
  }
}

export async function runAgent(root: string, options: RunOptions): Promise<RunReport> {
  const config = readConfig(root);
  const clock = options.clock ?? systemClock;
  const choose = (stage: string): AgentInvocation =>
    selectAgent(config, { agent: options.agent, model: options.model, role: "task", route: routeOf(config, stage) });
  for (const route of plannedRoutes(config, options)) {
    selectAgent(config, { agent: options.agent, model: options.model, role: "task", route });
  }
  const runnable = await runnableTask(root, options);
  for (const stage of await stagesLeft(root, runnable.id)) choose(stage);
  await requireTrustedConfig({ config, root }, "run an agent");
  const paths = await runPaths(root);
  const runId = options.runId ?? nextTimestampId(clock(), (taken) => turnsFileExists(paths, taken));
  if (options.unattended !== true) pruneRunFiles(paths, runId);
  const id = runnable.claim ? (await startTask(root, runnable.id, { clock })).task.contract.id : runnable.id;
  const sleeps = options.unattended !== true;
  const ledger = runLedger(paths, runId, id, clock);
  const settle: Settler = async (completion) =>
    attemptOf(await finishedTurn(root, { ...completion, clock, ledger, sleep: sleeps, task: id }));
  const session: Session = { clock, config, faults: 0, id, ledger, root, settle };
  const turns: AgentTurn[] = [];
  const settles: StageSettle[] = [];
  const report = (ending: RunEnding): RunReport => ({
    agent: options.agent ?? null,
    ...ending,
    settles,
    task: id,
    turns,
  });
  const resumed = await resumedProgress(session, options.resume, settles);
  if (resumed.ending !== null) return report(resumed.ending);
  let pending = resumed.pending;
  for (;;) {
    const view = await showTask(root, id);
    const { record } = view.task;
    const stage = view.stage ?? "";
    if (record.status === "done") return report({ outcome: "done", reason: null, waitsFor: null });
    if (record.status === "blocked") return report({ outcome: "blocked", reason: record.question, waitsFor: null });
    if (await frozenInputsChanged(root, id)) return report(contractEnding(id));
    if (
      pending.resettle !== null ||
      settlesWithoutTurn(record, stageOf(root, record, view.task.contract.pack), config)
    ) {
      const progress = await settleWithoutTurn(session, stage, settles);
      if (progress.ending !== null) return report(progress.ending);
      pending = progress.pending;
      continue;
    }
    if (isWaiting(record, stage)) return report(waitingEnding(id, stage));
    const notes = holdsWaitingResult(record, stage) ? notesSinceWait(record) : [];
    const lead: PromptLead = notes.length > 0 ? { kind: "notes", notes } : pending.lead;
    ledger.turn = null;
    const reviews = ledger.reviews.length;
    const result = await agentTurn({
      agent: choose(stage),
      clock,
      config,
      id,
      lead,
      ledger,
      output: options.output ?? "inherit",
      root,
      runId,
      settle,
      ...(options.hooks === undefined ? {} : { hooks: options.hooks }),
    });
    await recordSettle(session, {
      attempt: result.attempt,
      failing: result.turn.failing,
      gates: !result.frozen && result.turn.outcome !== "silent",
      outcome: result.turn.outcome,
      reviews,
      stage: result.turn.stage,
      turn: ledger.turn,
    });
    options.hooks?.onSettled?.();
    turns.push(result.turn);
    if (result.frozen) return report(contractEnding(id));
    const progress =
      result.attempt === null
        ? await fault(session, result.cause ?? "", {
            lead: { kind: "silent", cause: result.cause ?? "" },
            resettle: null,
          })
        : await settledProgress(session, result.attempt);
    if (progress.ending !== null) return report(progress.ending);
    pending = progress.pending;
  }
}

async function resumedProgress(
  session: Session,
  resume: RunResume | undefined,
  settles: StageSettle[],
): Promise<Progress> {
  switch (resume) {
    case undefined:
      return { ending: null, pending: FRESH };
    case "interrupted":
      return { ending: null, pending: INTERRUPTED };
    case "settle":
      return { ending: null, pending: { lead: { kind: "none" }, resettle: "resume" } };
    case "gone": {
      const view = await showTask(session.root, session.id);
      if (view.task.record.status !== "active") return { ending: null, pending: FRESH };
      session.ledger.turn = null;
      const reviews = session.ledger.reviews.length;
      const settled = await settleOrFrozen(session.settle, { successOnly: true });
      if ("frozen" in settled) return { ending: contractEnding(session.id), pending: FRESH };
      if (!settled.recorded) return { ending: null, pending: INTERRUPTED };
      settles.push(settleEntry(view.stage ?? "", settled.attempt, session.clock(), 0));
      await recordSettle(session, noTurnSettle(view.stage ?? "", settled.attempt, reviews));
      return settledProgress(session, settled.attempt);
    }
  }
}

async function settleWithoutTurn(session: Session, stage: string, settles: StageSettle[]): Promise<Progress> {
  const startedAt = session.clock();
  const started = performance.now();
  session.ledger.turn = null;
  const reviews = session.ledger.reviews.length;
  const settled = await settleOrFrozen(session.settle, {});
  if ("frozen" in settled) return { ending: contractEnding(session.id), pending: FRESH };
  const { attempt } = settled;
  settles.push(settleEntry(stage, attempt, startedAt, Math.round(performance.now() - started)));
  await recordSettle(session, noTurnSettle(stage, attempt, reviews));
  return settledProgress(session, attempt);
}

function noTurnSettle(stage: string, attempt: StageAttempt, reviews: number): SettleRecord {
  const failing = failingKinds(attempt);
  return {
    attempt,
    failing,
    gates: true,
    outcome: attempt.outcome,
    reviews,
    stage: attempt.stage || stage,
    turn: null,
  };
}

async function recordSettle(session: Session, settled: SettleRecord): Promise<void> {
  const { ledger } = session;
  const attempts = settled.attempt?.attempts ?? (await showTask(session.root, session.id)).task.record.attempts;
  const tree = settled.gates ? await treeHash(session.root, [RECORD_GLOB]) : null;
  const review = ledger.reviews.length > settled.reviews ? (ledger.reviews.at(-1) ?? null) : null;
  const fault = settled.outcome === "silent" ? settled.turn : settled.outcome === "unavailable" ? review : null;
  recordSettled(ledger, {
    attempts,
    failing: settled.failing,
    fault,
    outcome: settled.outcome,
    stage: settled.stage,
    tree,
    turn: settled.turn,
  });
}

function settleEntry(stage: string, attempt: StageAttempt, startedAt: string, durationMs: number): StageSettle {
  return { durationMs, failing: failingKinds(attempt), outcome: attempt.outcome, stage, startedAt };
}

async function settledProgress(session: Session, attempt: StageAttempt): Promise<Progress> {
  if (attempt.outcome === "unavailable") {
    const cause = `No agent gave a verdict: ${unavailableProblems(attempt.gates).join("; ")}`;
    return fault(session, cause, { lead: { kind: "none" }, resettle: cause });
  }
  session.faults = 0;
  switch (attempt.outcome) {
    case "done":
      return { ending: { outcome: "done", reason: null, waitsFor: null }, pending: FRESH };
    case "blocked":
      return { ending: { outcome: "blocked", reason: attempt.question, waitsFor: null }, pending: FRESH };
    case "waiting":
      return { ending: waitingEnding(session.id, attempt.stage), pending: FRESH };
    case "advanced":
      return { ending: null, pending: FRESH };
    case "failed":
      return { ending: null, pending: { lead: { attempt, kind: "failure" }, resettle: null } };
  }
}

async function fault(session: Session, cause: string, retry: Pending): Promise<Progress> {
  session.faults += 1;
  if (session.faults > session.config.run.retries) {
    return { ending: { outcome: "unavailable", reason: cause, waitsFor: null }, pending: FRESH };
  }
  await Bun.sleep(session.config.run.retryDelaySeconds * MS_PER_SECOND);
  return { ending: null, pending: retry };
}

function settlesWithoutTurn(record: TaskRecord, stage: Stage | undefined, config: AriConfig): boolean {
  if (stage === undefined) return false;
  const personGate = stage.gates.some(
    (gate) =>
      gate.kind === "approval" ||
      (gate.kind === "review" && config.review.agent === undefined && config.review.command === null),
  );
  if (!personGate) return false;
  const failure = record.lastFailure;
  const since = failure !== null && failure.stage === stage.name ? failure.at : "";
  return record.approvals.some((approval) => approval.stage === stage.name && approval.at > since);
}

function stageOf(root: string, record: TaskRecord, pack: string): Stage | undefined {
  return resolvePack(pack, listProjectPacks(root)).stages[record.stage];
}

function contractEnding(id: string): RunEnding {
  return {
    outcome: "waiting",
    reason: `The contract or gates of ${id} changed after they were frozen: ask a person to run 'ari approve ${id} --contract --reason <text>'.`,
    waitsFor: "contract",
  };
}

function waitingEnding(id: string, stage: string): RunEnding {
  return { outcome: "waiting", reason: waitingInstruction(id, stage), waitsFor: "approval" };
}

function attemptOf(finished: FinishedStage): StageAttempt & { recorded: boolean } {
  const { attempts, budget, gates, outcome, recorded, stage, task } = finished;
  return { attempts, budget, gates, outcome, question: task.record.question, recorded, stage };
}

async function finishedTurn(root: string, options: FinishOptions): Promise<FinishedStage> {
  const finished = await finishStage(root, options);
  for (const warning of finished.warnings) process.stderr.write(`${warning}\n`);
  return finished;
}

function routeOf(config: AriConfig, stage: string): AgentRef | null {
  return config.routing.stages[stage] ?? config.routing.default;
}

export function plannedRoutes(config: AriConfig, options: Pick<RunOptions, "agent">): (AgentRef | null)[] {
  if (options.agent !== undefined) return [null];
  const routes = [config.routing.default, ...Object.values(config.routing.stages)].filter((route) => route !== null);
  return routes.length === 0 ? [null] : routes;
}

async function stagesLeft(root: string, id: string): Promise<string[]> {
  const { contract, record } = (await showTask(root, id)).task;
  const { stages } = resolvePack(contract.pack, listProjectPacks(root));
  return stages.slice(record.status === "ready" ? 0 : record.stage).map((stage) => stage.name);
}

async function runnableTask(root: string, options: RunOptions): Promise<RunnableTask> {
  if (options.task === undefined) return nextRunnableTask(root);
  const view = await showTask(root, options.task);
  const { status } = view.task.record;
  const id = view.task.contract.id;
  switch (status) {
    case "ready":
      return { claim: true, id };
    case "active":
      return { claim: !view.active, id };
    case "blocked":
      throw blockedTask(view.task.record);
    case "draft":
      throw new Exit(`Task "${id}" is a draft`, `Complete its contract, then run '${startCommand(id)}'`);
    case "done":
      throw new Exit(`Task "${id}" is already done`, "Run 'ari next' to see what to do");
  }
}

async function nextRunnableTask(root: string): Promise<RunnableTask> {
  const action = await next(root);
  if (action.task !== null && (action.action === "continue" || action.action === "wait")) {
    return { claim: false, id: action.task };
  }
  if (action.task !== null && action.action === "start") {
    const { record } = (await showTask(root, action.task)).task;
    if (record.status === "blocked") throw blockedTask(record);
    return { claim: true, id: action.task };
  }
  if (action.task !== null && action.action === "resolve") {
    throw new Exit(`Task "${action.task}" is blocked`, blockedHint(action.task));
  }
  throw new Exit(`No task can run: ${action.instruction}`, `Run ${action.commands.map((c) => `'${c}'`).join(", ")}`);
}

function blockedTask({ id, question }: TaskRecord): Exit {
  return new Exit(`Task "${id}" is blocked: ${question ?? "no question was recorded"}`, blockedHint(id));
}

function blockedHint(id: string): string {
  return `A person answers it with '${answerCommand(id)}'`;
}
