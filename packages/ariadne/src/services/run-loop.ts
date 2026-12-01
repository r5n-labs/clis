import { Exit } from "@r5n/cli-core";
import type { AgentConfig, GateKind, GateResult, HistoryType, TaskStatus } from "../domain/types";
import { buildContext } from "./context";
import { isInterrupted, onInterrupt } from "./interrupts";
import { signalGroup } from "./process-group";
import { type SleepReport, sleep } from "./sleep";
import { readConfig } from "./store";
import {
  type Clock,
  type CompletionOutcome,
  completeStage,
  next,
  type StageCompletion,
  showTask,
  startTask,
} from "./workflow";

export type AgentOutput = "inherit" | "stderr";
export type RunOptions = { agent: string; task?: string; output?: AgentOutput; clock?: Clock };
export type AgentTurn = { stage: string; agentExitCode: number; outcome: CompletionOutcome; failing: GateKind[] };
export type RunReport = { task: string; agent: string; outcome: "done" | "blocked"; turns: AgentTurn[] };
export type FinishedStage = StageCompletion & { sleep: SleepReport | null };

const PROMPT_PLACEHOLDER = "{prompt}";
const STDERR_DESCRIPTOR = 2;
const DETAIL_LINES_SHOWN = 20;
const SECTION_BREAK = "\n\n";
const FAILURE_EXIT_CODE = 1;
const AGENT_GRACE_MS = 5000;
const STAGE_RESULT_EVENTS: readonly HistoryType[] = ["advanced", "done", "failed"];

type StageAttempt = Pick<StageCompletion, "attempts" | "budget" | "gates" | "outcome" | "stage">;

export async function finishStage(root: string, options: { clock?: Clock } = {}): Promise<FinishedStage> {
  const completion = await completeStage(root, options);
  const consolidated = completion.outcome === "done" ? await sleep(root) : null;
  return { ...completion, sleep: consolidated };
}

export async function runAgent(root: string, options: RunOptions): Promise<RunReport> {
  const agent = agentCommand(root, options.agent);
  const id = await runnableTask(root, options);
  const turns: AgentTurn[] = [];
  let failure: StageAttempt | null = null;
  for (;;) {
    const prompt = await agentPrompt(root, id, failure);
    const recorded = (await showTask(root, id)).task.record.history.length;
    const agentExitCode = await spawnAgent(options.agent, agent, prompt, root, options.output ?? "inherit");
    const attempt = (await recordedAttempt(root, id, recorded)) ?? (await finishStage(root, { clock: options.clock }));
    const failing = attempt.gates.filter((gate) => !gate.ok).map((gate) => gate.gate);
    turns.push({ agentExitCode, failing, outcome: attempt.outcome, stage: attempt.stage });
    if (attempt.outcome === "done" || attempt.outcome === "blocked") {
      return { agent: options.agent, outcome: attempt.outcome, task: id, turns };
    }
    failure = attempt.outcome === "failed" ? attempt : null;
  }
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
    stage: settled?.stage ?? view.stage ?? "",
  };
}

function settledOutcome(status: TaskStatus, event: HistoryType | undefined): CompletionOutcome | null {
  if (status === "done" || status === "blocked") return status;
  if (event === "failed") return "failed";
  return event === "advanced" ? "advanced" : null;
}

function agentCommand(root: string, name: string): AgentConfig {
  const agent = readConfig(root).agents[name];
  if (agent === undefined) {
    throw new Exit(
      `No agent "${name}" is configured`,
      `Add "agents": { "${name}": { "command": ["<binary>", "<non-interactive flag>", "{prompt}"] } } to .ari/config.json`,
    );
  }
  if (agent.command.some((part) => part.includes(PROMPT_PLACEHOLDER))) return agent;
  throw new Exit(
    `The command of agent "${name}" has no ${PROMPT_PLACEHOLDER} argument`,
    `Put ${PROMPT_PLACEHOLDER} where the agent takes its prompt in agents.${name}.command`,
  );
}

async function runnableTask(root: string, options: RunOptions): Promise<string> {
  if (options.task === undefined) return nextRunnableTask(root, options.clock);
  const view = await showTask(root, options.task);
  const { question, status } = view.task.record;
  const id = view.task.contract.id;
  switch (status) {
    case "ready":
      return (await startTask(root, id, { clock: options.clock })).task.contract.id;
    case "active":
      if (!view.active) await startTask(root, id, { clock: options.clock });
      return id;
    case "blocked":
      throw new Exit(`Task "${id}" is blocked: ${question ?? "no question was recorded"}`, blockedHint(id));
    case "draft":
      throw new Exit(`Task "${id}" is a draft`, `Complete its contract, then run 'ari ready ${id}'`);
    case "done":
      throw new Exit(`Task "${id}" is already done`, "Run 'ari next' to see what to do");
  }
}

async function nextRunnableTask(root: string, clock: Clock | undefined): Promise<string> {
  const action = await next(root);
  if (action.task !== null && action.action === "continue") return action.task;
  if (action.task !== null && action.action === "start") {
    return (await startTask(root, action.task, { clock })).task.contract.id;
  }
  if (action.task !== null && action.action === "resolve") {
    throw new Exit(`Task "${action.task}" is blocked`, blockedHint(action.task));
  }
  throw new Exit(`No task can run: ${action.instruction}`, `Run ${action.commands.map((c) => `'${c}'`).join(", ")}`);
}

function blockedHint(id: string): string {
  return `A human answers it with 'ari resolve ${id} --answer <text>'`;
}

async function agentPrompt(root: string, id: string, failure: StageAttempt | null): Promise<string> {
  const view = await showTask(root, id);
  const context = (await buildContext(root, { id })).text;
  const instruction = `Current stage: ${view.stage ?? "none"}. ${view.instruction ?? ""}`.trim();
  const rules = [
    `Work only inside the scope of task "${id}". Do not edit files under .ari/ other than the task contract.`,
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

async function spawnAgent(
  name: string,
  agent: AgentConfig,
  prompt: string,
  root: string,
  output: AgentOutput,
): Promise<number> {
  const argv = agent.command.map((part) => part.replaceAll(PROMPT_PLACEHOLDER, () => prompt));
  let child: ReturnType<typeof Bun.spawn>;
  try {
    child = Bun.spawn(argv, {
      cwd: root,
      detached: true,
      stderr: "inherit",
      stdin: "ignore",
      stdout: output === "inherit" ? "inherit" : STDERR_DESCRIPTOR,
    });
  } catch (error) {
    throw new Exit(
      `Agent "${name}" could not start: ${argv[0] ?? ""}`,
      `Fix agents.${name}.command in .ari/config.json`,
      FAILURE_EXIT_CODE,
      { cause: error },
    );
  }
  const release = onInterrupt(() => stopAgent(child));
  const exitCode = await child.exited;
  if (isInterrupted()) await new Promise<never>(() => undefined);
  release();
  return exitCode;
}

async function stopAgent(child: Bun.Subprocess): Promise<void> {
  signalGroup(child.pid, "SIGTERM");
  await Promise.race([child.exited, Bun.sleep(AGENT_GRACE_MS)]);
  signalGroup(child.pid, "SIGKILL");
}
