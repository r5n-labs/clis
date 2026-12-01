import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { type RunReport, runAgent } from "../services/run-loop";
import { projectRoot, requireText } from "./shared";

const FAILURE_EXIT_CODE = 1;

export const run = defineCommand({
  args: args({
    agent: { description: "Agent name from config.agents", type: "string" },
    task: { description: "Task id (defaults to the active task, then the next startable one)", type: "string" },
  }),
  description: "Drive a task headlessly with an agent until it is done, blocked or out of attempts",
  examples: ["ari run --agent claude", "ari run --agent codex --task add-profile-inheritance --json"],
  json: true,
  name: "run",
  run: async (ctx) => {
    const agent = requireText(ctx.args.agent, "--agent", "ari run --agent <name>");
    const report = await runAgent(await projectRoot(), {
      agent,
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
      `turn ${index + 1}: stage ${turn.stage}, agent exit ${turn.agentExitCode}, ${turn.outcome}${
        turn.failing.length === 0 ? "" : ` (${turn.failing.join(", ")})`
      }`,
  );
  return [...turns, `Task "${report.task}" is ${report.outcome}`].join("\n");
}
