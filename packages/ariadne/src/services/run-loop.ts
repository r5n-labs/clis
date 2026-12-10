import { Exit, errorMessage } from "@r5n/cli-core";
import { acceptCommand, answerCommand, startCommand } from "../domain/commands";
import { resolvePack } from "../domain/packs";
import type { AgentRef, AriConfig, GateKind, GateResult, HistoryType, TaskRecord, TaskStatus } from "../domain/types";
import { type AgentInvocation, agentEnvironment, runAgentProcess, selectAgent } from "./agent-process";
import type { Clock } from "./clock";
import { buildContext } from "./context";
import { type SleepReport, sleep } from "./sleep";
import { snapshotAutomatically } from "./snapshots/save";
import { listProjectPacks, readConfig } from "./store";
import { requireTrustedConfig } from "./trust/guard";
import {
  type CompletionOptions,
  type CompletionOutcome,
  completeStage,
  FROZEN_GATES_CHANGED,
  next,
  type StageCompletion,
  showTask,
  startTask,
} from "./workflow";

export type AgentOutput = "inherit" | "stderr";
export type RunOptions = { agent?: string; model?: string; task?: string; output?: AgentOutput; clock?: Clock };
export type TurnOutcome = CompletionOutcome | "waiting";
export type RunOutcome = "done" | "blocked" | "waiting";
export type WaitsFor = "approval" | "contract";
export type AgentTurn = {
  stage: string;
  agent: string;
  model: string | null;
  agentExitCode: number;
  timedOut: boolean;
  outcome: TurnOutcome;
  failing: GateKind[];
};
export type RunReport = {
  task: string;
  agent: string | null;
  outcome: RunOutcome;
  reason: string | null;
  waitsFor: WaitsFor | null;
  turns: AgentTurn[];
};
export type FinishedStage = StageCompletion & {
  sleep: SleepReport | null;
  snapshot: string | null;
  warnings: string[];
};

const DETAIL_LINES_SHOWN = 20;
const SECTION_BREAK = "\n\n";
const STAGE_RESULT_EVENTS: readonly HistoryType[] = ["advanced", "done", "failed"];
const NO_SLEEP = { report: null, warning: null };
const NO_SNAPSHOT = { id: null, warning: null };

type StageAttempt = Pick<StageCompletion, "attempts" | "budget" | "gates" | "outcome" | "stage"> & {
  question: string | null;
};
type RunEnding = Pick<RunReport, "outcome" | "reason" | "waitsFor">;
type TurnContext = { id: string; recorded: number; stage: string; clock: Clock | undefined };
type SettledTurn = Pick<AgentTurn, "failing" | "outcome" | "stage"> & {
  ending: RunEnding | null;
  failure: StageAttempt | null;
};
type RunnableTask = { id: string; claim: boolean };
type SleepAfterDone = { report: SleepReport | null; warning: string | null };

export async function finishStage(root: string, options: CompletionOptions = {}): Promise<FinishedStage> {
  const completion = await completeStage(root, options);
  const id = completion.task.contract.id;
  const consolidated = completion.outcome === "done" ? await sleepAfterDone(root, id) : NO_SLEEP;
  const saved =
    completion.outcome === "advanced" ? await snapshotAutomatically(root, id, "stage", options) : NO_SNAPSHOT;
  const warnings = [consolidated.warning, saved.warning].filter((warning) => warning !== null);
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
  const choose = (stage: string): AgentInvocation =>
    selectAgent(config, { agent: options.agent, model: options.model, role: "task", route: routeOf(config, stage) });
  for (const route of plannedRoutes(config, options)) {
    selectAgent(config, { agent: options.agent, model: options.model, role: "task", route });
  }
  const runnable = await runnableTask(root, options);
  for (const stage of await stagesLeft(root, runnable.id)) choose(stage);
  await requireTrustedConfig({ config, root }, "run an agent");
  const id = runnable.claim
    ? (await startTask(root, runnable.id, { clock: options.clock })).task.contract.id
    : runnable.id;
  const turns: AgentTurn[] = [];
  let failure: StageAttempt | null = null;
  for (;;) {
    const view = await showTask(root, id);
    const agent = choose(view.stage ?? "");
    const prompt = await agentPrompt(root, id, failure);
    const recorded = view.task.record.history.length;
    const ran = await runAgentProcess(agent, prompt, {
      cwd: root,
      environment: agentEnvironment(agent.config),
      stdout: options.output ?? "inherit",
      trust: { config, root },
    });
    const settled = await settleTurn(root, { clock: options.clock, id, recorded, stage: view.stage ?? "" });
    turns.push({
      agent: agent.name,
      agentExitCode: ran.exitCode,
      failing: settled.failing,
      model: agent.model,
      outcome: settled.outcome,
      stage: settled.stage,
      timedOut: ran.timedOut,
    });
    if (settled.ending !== null) return { agent: options.agent ?? null, ...settled.ending, task: id, turns };
    failure = settled.failure;
  }
}

async function settleTurn(root: string, turn: TurnContext): Promise<SettledTurn> {
  const attempt = await turnAttempt(root, turn);
  if (attempt instanceof Exit) {
    const reason = `${attempt.message}; ask a person to accept the change ('${acceptCommand(turn.id)}')`;
    const ending = { outcome: "waiting", reason, waitsFor: "contract" } as const;
    return { ending, failing: [], failure: null, outcome: "waiting", stage: turn.stage };
  }
  const failing = attempt.gates.filter((gate) => !gate.ok);
  const settled = { failing: failing.map((gate) => gate.gate), outcome: attempt.outcome, stage: attempt.stage };
  switch (attempt.outcome) {
    case "done":
      return { ...settled, ending: { outcome: "done", reason: null, waitsFor: null }, failure: null };
    case "blocked":
      return { ...settled, ending: { outcome: "blocked", reason: attempt.question, waitsFor: null }, failure: null };
    case "advanced":
      return { ...settled, ending: null, failure: null };
    case "failed": {
      if (!failing.every(isPeopleGate)) return { ...settled, ending: null, failure: attempt };
      const reason = failing.map((gate) => gate.summary).join("; ");
      return { ...settled, ending: { outcome: "waiting", reason, waitsFor: "approval" }, failure: null };
    }
  }
}

async function turnAttempt(root: string, { clock, id, recorded }: TurnContext): Promise<StageAttempt | Exit> {
  try {
    return (await recordedAttempt(root, id, recorded)) ?? attemptOf(await finishedTurn(root, { clock, task: id }));
  } catch (error) {
    if (error instanceof Exit && error._tag === FROZEN_GATES_CHANGED) return error;
    throw error;
  }
}

function attemptOf(finished: FinishedStage): StageAttempt {
  const { attempts, budget, gates, outcome, stage, task } = finished;
  return { attempts, budget, gates, outcome, question: task.record.question, stage };
}

function isPeopleGate(gate: GateResult): boolean {
  return gate.gate === "approval" || (gate.gate === "review" && gate.checks.length === 0);
}

async function finishedTurn(root: string, options: CompletionOptions): Promise<FinishedStage> {
  const finished = await finishStage(root, options);
  for (const warning of finished.warnings) process.stderr.write(`${warning}\n`);
  return finished;
}

function routeOf(config: AriConfig, stage: string): AgentRef | null {
  return config.routing.stages[stage] ?? config.routing.default;
}

function plannedRoutes(config: AriConfig, options: RunOptions): (AgentRef | null)[] {
  if (options.agent !== undefined) return [null];
  const routes = [config.routing.default, ...Object.values(config.routing.stages)].filter((route) => route !== null);
  return routes.length === 0 ? [null] : routes;
}

async function recordedAttempt(root: string, id: string, recorded: number): Promise<StageAttempt | null> {
  const view = await showTask(root, id);
  const { contract, record } = view.task;
  const settled = record.history.slice(recorded).findLast((event) => STAGE_RESULT_EVENTS.includes(event.type));
  const outcome = settledOutcome(record.status, settled?.type);
  if (outcome === null) return null;
  return {
    attempts: record.attempts,
    budget: contract.budget.attempts,
    gates: settled?.type === "failed" ? (record.lastFailure?.gates ?? []) : [],
    outcome,
    question: record.question,
    stage: settled?.stage ?? view.stage ?? "",
  };
}

function settledOutcome(status: TaskStatus, event: HistoryType | undefined): CompletionOutcome | null {
  if (status === "done" || status === "blocked") return status;
  if (event === "failed") return "failed";
  return event === "advanced" ? "advanced" : null;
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
  if (action.task !== null && action.action === "continue") return { claim: false, id: action.task };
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

async function agentPrompt(root: string, id: string, failure: StageAttempt | null): Promise<string> {
  const view = await showTask(root, id);
  const context = (await buildContext(root, { id })).text;
  const instruction = `Current stage: ${view.stage ?? "none"}. ${view.instruction ?? ""}`.trim();
  const rules = [
    `Work only inside the scope of task "${id}". Under .ari/, edit only the task's design, and its contract only when the stage asks for it.`,
    "When the stage's work is complete, stop. Ariadne then runs 'ari done' and sends you any failures.",
  ].join("\n");
  const report = failure === null ? [] : [failureReport(failure)];
  return [context, instruction, ...report, rules].join(SECTION_BREAK);
}

function failureReport(failure: StageAttempt): string {
  const lines = failure.gates.filter((gate) => !gate.ok).flatMap((gate) => gateLines(gate));
  return [`'ari done' failed (attempt ${failure.attempts} of ${failure.budget}):`, ...lines].join("\n");
}

function gateLines(gate: GateResult): string[] {
  const details = gate.details.slice(0, DETAIL_LINES_SHOWN).map((detail) => `  - ${detail}`);
  const tails = gate.checks.filter((check) => !check.ok).map((check) => `  ${check.name} output:\n${check.outputTail}`);
  return [`- ${gate.gate}: ${gate.summary}`, ...details, ...tails];
}
