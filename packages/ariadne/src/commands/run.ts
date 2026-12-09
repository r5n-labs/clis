import { args, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { type RunReport, runAgent } from "../services/run-loop";
import { optionalText, projectRoot, requireOutsideRun } from "./shared";

export const run = defineCommand({
  args: args({
    agent: { description: "Agent name from config.agents (default: the routing for each stage)", type: "string" },
    model: { description: "Model for the agent, overriding its model and the routing's", type: "string" },
    task: { description: "Task id (defaults to the active task, then the next startable one)", type: "string" },
  }),
  description: "Drive a task headlessly with agents until it is done, blocked, waiting for a person or unavailable",
  examples: [
    "ari run --agent claude",
    "ari run --agent codex --model gpt-5.5 --task add-profile-inheritance --json",
    "ari run --json",
  ],
  json: true,
  name: "run",
  tier: "advanced",
  run: async (ctx) => {
    requireOutsideRun("ari run");
    const report = await runAgent(await projectRoot(), {
      agent: optionalText(ctx.args.agent, "--agent"),
      model: optionalText(ctx.args.model, "--model"),
      output: ctx.json ? "stderr" : "inherit",
      task: optionalText(ctx.args.task, "--task"),
    });
    ctx.output.result(report, renderRun);
    return report.outcome === "done" ? undefined : FAILURE_EXIT_CODE;
  },
});

function renderRun(report: RunReport): string {
  const turns = report.turns.map(
    (turn, index) =>
      `turn ${index + 1}: stage ${turn.stage}, ${turn.agent}${turn.model === null ? "" : ` (${turn.model})`} ${
        turn.timedOut ? "timed out" : `exit ${turn.agentExitCode}`
      }, ${turn.outcome}${failingText(turn.failing)}`,
  );
  const settles = report.settles.map(
    (settle) => `gates of stage ${settle.stage} without a turn: ${settle.outcome}${failingText(settle.failing)}`,
  );
  const reason = report.reason === null ? "" : `: ${report.reason}`;
  return [...turns, ...settles, `Task "${report.task}" is ${report.outcome}${reason}`].join("\n");
}

function failingText(failing: readonly string[]): string {
  return failing.length === 0 ? "" : ` (${failing.join(", ")})`;
}
