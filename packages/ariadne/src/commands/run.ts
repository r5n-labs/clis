import { args, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { type RunReport, runAgent } from "../services/run-loop";
import { optionalText, projectRoot } from "./shared";

export const run = defineCommand({
  args: args({
    agent: { description: "Agent name from config.agents (default: the routing for each stage)", type: "string" },
    model: { description: "Model for the agent, overriding its model and the routing's", type: "string" },
    task: { description: "Task id (defaults to the active task, then the next startable one)", type: "string" },
  }),
  description:
    "Drive a task headlessly with an agent until it is done, blocked, out of attempts or waiting for a person",
  examples: [
    "ari run --agent claude",
    "ari run --agent codex --model gpt-5.5 --task add-profile-inheritance --json",
    "ari run --json",
  ],
  json: true,
  name: "run",
  tier: "advanced",
  run: async (ctx) => {
    const report = await runAgent(await projectRoot(), {
      agent: optionalText(ctx.args.agent, "--agent"),
      model: optionalText(ctx.args.model, "--model"),
      output: ctx.json ? "stderr" : "inherit",
      task: ctx.args.task,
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
      }, ${turn.outcome}${turn.failing.length === 0 ? "" : ` (${turn.failing.join(", ")})`}`,
  );
  const reason = report.reason === null ? "" : `: ${report.reason}`;
  return [...turns, `Task "${report.task}" is ${report.outcome}${reason}`].join("\n");
}
