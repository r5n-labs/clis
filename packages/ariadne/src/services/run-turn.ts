import { Exit } from "@r5n/cli-core";
import { PROMPT_PLACEHOLDER } from "../domain/agents-config";
import { isWaiting } from "../domain/outcomes";
import type { AriConfig, GateKind, HistoryType, TaskRecord } from "../domain/types";
import { type AgentInvocation, agentArgv, agentEnvironment, runAgentProcess } from "./agent-process";
import type { Clock } from "./clock";
import type { GroupIdentity } from "./process-identity";
import { treeHash } from "./repo";
import { closeOpenReviews, type Ledger, taskRecorder } from "./run-ledger/ledger";
import { RUN_VARIABLE } from "./run-marker";
import type { PromptLead, StageAttempt } from "./run-prompt";
import { runPrompt } from "./run-prompt";
import { RECORD_GLOB } from "./store";
import {
  type CompletionOptions,
  type CompletionOutcome,
  FROZEN_GATES_CHANGED,
  showTask,
  type TaskView,
} from "./workflow";

export type AgentOutput = "inherit" | "stderr";
export type TurnOutcome = CompletionOutcome | "silent";
export type TurnEnd = "finished" | "timed-out" | "exited";
export type AgentTurn = {
  stage: string;
  agent: string;
  model: string | null;
  agentExitCode: number;
  timedOut: boolean;
  startedAt: string;
  durationMs: number;
  ended: TurnEnd;
  settled: boolean;
  outcome: TurnOutcome;
  failing: GateKind[];
};
export type StageSettle = {
  stage: string;
  startedAt: string;
  durationMs: number;
  outcome: CompletionOutcome;
  failing: GateKind[];
};
export type Settlement = { attempt: StageAttempt; recorded: boolean } | { frozen: true };
export type Settler = (options: CompletionOptions) => Promise<StageAttempt & { recorded: boolean }>;
export type TurnRequest = {
  root: string;
  id: string;
  runId: string;
  agent: AgentInvocation;
  config: AriConfig;
  lead: PromptLead;
  output: AgentOutput;
  clock: Clock;
  settle: Settler;
  ledger: Ledger;
  hooks?: TurnHooks;
};
export type TurnMark = { history: number; lastFailureAt: string | null };
export type TurnHooks = { onSpawn?: (group: GroupIdentity, mark: TurnMark) => void; onExit?: () => void };
export type TurnResult = { turn: AgentTurn; attempt: StageAttempt | null; cause: string | null; frozen: boolean };

type Before = TurnMark & { tree: string };

const STAGE_RESULT_EVENTS: readonly HistoryType[] = ["advanced", "done", "failed"];

export async function agentTurn(request: TurnRequest): Promise<TurnResult> {
  const { agent, clock, config, id, root } = request;
  const view = await showTask(root, id);
  const stage = view.stage ?? "";
  const before = await stateBefore(root, view.task.record);
  const prompt = await runPrompt(root, id, request.lead);
  const timeoutSeconds = agent.config.timeoutSeconds ?? config.run.turnTimeoutSeconds;
  const startedAt = clock();
  const started = performance.now();
  const { ledger } = request;
  const onSpawn = request.hooks?.onSpawn;
  const launch = {
    agent: agent.name,
    attempts: view.task.record.attempts,
    command: agentArgv(agent, PROMPT_PLACEHOLDER),
    cwd: root,
    model: agent.model,
    stage,
  };
  const recorder = taskRecorder(ledger, launch, config.run.usage[agent.name] ?? null, (n) => {
    ledger.turn = n;
  });
  const ran = await runAgentProcess(agent, prompt, {
    cwd: root,
    environment: { ...agentEnvironment(agent.config), [RUN_VARIABLE]: request.runId },
    recorder,
    stdout: request.output,
    timeoutSeconds,
    trust: { config, root },
    ...(onSpawn === undefined ? {} : { onSpawn: (group: GroupIdentity) => onSpawn(group, before) }),
  });
  if (ledger.turn !== null) closeOpenReviews(ledger, ledger.turn);
  const durationMs = Math.round(performance.now() - started);
  const unchanged = !ran.timedOut && ran.exitCode !== 0 && (await treeHash(root, [RECORD_GLOB])) === before.tree;
  if (!ran.timedOut && !unchanged) request.hooks?.onExit?.();
  const ended: TurnEnd = ran.timedOut ? "timed-out" : ran.exitCode === 0 ? "finished" : "exited";
  const base = { agent: agent.name, agentExitCode: ran.exitCode, durationMs, ended, model: agent.model, startedAt };
  const turn = (fields: Pick<AgentTurn, "failing" | "outcome" | "settled" | "stage">): AgentTurn => ({
    ...base,
    ...fields,
    timedOut: ran.timedOut,
  });
  const silent = (cause: string): TurnResult => ({
    attempt: null,
    cause,
    frozen: false,
    turn: turn({ failing: [], outcome: "silent", settled: false, stage }),
  });

  const own = await recordedAttempt(root, id, before);
  if (own !== null) return settledTurn(turn, own, true);
  if (ran.timedOut) {
    const cause = `the agent ${agent.name} did not finish within ${timeoutSeconds} seconds`;
    const settled = await settleOrFrozen(request.settle, { successOnly: true });
    if ("frozen" in settled) return frozenTurn(turn, stage);
    return settled.recorded ? settledTurn(turn, settled.attempt, true) : silent(cause);
  }
  if (unchanged) return silent(`the agent ${agent.name} exited with ${ran.exitCode} and changed nothing`);
  const settled = await settleOrFrozen(request.settle, {});
  if ("frozen" in settled) return frozenTurn(turn, stage);
  return settledTurn(turn, settled.attempt, settled.recorded);
}

export async function settleOrFrozen(settle: Settler, options: CompletionOptions): Promise<Settlement> {
  try {
    const { recorded, ...attempt } = await settle(options);
    return { attempt, recorded };
  } catch (error) {
    if (error instanceof Exit && error._tag === FROZEN_GATES_CHANGED) return { frozen: true };
    throw error;
  }
}

export function failingKinds(attempt: StageAttempt): GateKind[] {
  return attempt.gates.filter((gate) => !gate.ok).map((gate) => gate.gate);
}

function settledTurn(
  turn: (fields: Pick<AgentTurn, "failing" | "outcome" | "settled" | "stage">) => AgentTurn,
  attempt: StageAttempt,
  recorded: boolean,
): TurnResult {
  return {
    attempt,
    cause: null,
    frozen: false,
    turn: turn({ failing: failingKinds(attempt), outcome: attempt.outcome, settled: recorded, stage: attempt.stage }),
  };
}

function frozenTurn(
  turn: (fields: Pick<AgentTurn, "failing" | "outcome" | "settled" | "stage">) => AgentTurn,
  stage: string,
): TurnResult {
  return {
    attempt: null,
    cause: null,
    frozen: true,
    turn: turn({ failing: [], outcome: "waiting", settled: false, stage }),
  };
}

async function stateBefore(root: string, record: TaskRecord): Promise<Before> {
  return {
    history: record.history.length,
    lastFailureAt: record.lastFailure?.at ?? null,
    tree: await treeHash(root, [RECORD_GLOB]),
  };
}

async function recordedAttempt(root: string, id: string, before: TurnMark): Promise<StageAttempt | null> {
  return recordedResult(await showTask(root, id), before);
}

export function recordedResult(view: TaskView, before: TurnMark): StageAttempt | null {
  const { contract, record } = view.task;
  const stage = view.stage ?? "";
  const event = record.history.slice(before.history).findLast((entry) => STAGE_RESULT_EVENTS.includes(entry.type));
  const failed = event?.type === "failed" ? (record.lastFailure?.gates ?? []) : [];
  const attempt = (outcome: CompletionOutcome, gates: StageAttempt["gates"]): StageAttempt => ({
    attempts: record.attempts,
    budget: contract.budget.attempts,
    gates,
    outcome,
    question: record.question,
    stage: event?.stage ?? stage,
  });
  if (record.status === "done" || record.status === "blocked") return attempt(record.status, failed);
  if (event?.type === "failed") return attempt("failed", failed);
  if (event?.type === "advanced") return attempt("advanced", []);
  const waited = record.lastFailure !== null && record.lastFailure.at !== before.lastFailureAt;
  return waited && isWaiting(record, stage) ? attempt("waiting", record.lastFailure?.gates ?? []) : null;
}

export function newestFailure(view: TaskView): StageAttempt | null {
  const { contract, record } = view.task;
  const newest = record.history.findLast((entry) => STAGE_RESULT_EVENTS.includes(entry.type));
  const failure = record.lastFailure;
  if (newest?.type !== "failed" || failure === null || failure.stage !== view.stage) return null;
  return {
    attempts: record.attempts,
    budget: contract.budget.attempts,
    gates: failure.gates,
    outcome: "failed",
    question: record.question,
    stage: failure.stage,
  };
}
