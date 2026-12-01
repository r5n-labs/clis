import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { type ReviewReport, reviewTask } from "../services/review/command";
import { describeFinding } from "../services/review/verdict";
import { optionalText, projectRoot } from "./shared";

const FAILURE_EXIT_CODE = 1;

export const review = defineCommand({
  args: args({
    agent: {
      description: "Review agent from config.agents (default: routing.review, then review.agent)",
      type: "string",
    },
    model: { description: "Model for the review agent", type: "string" },
    task: { description: "Task id (default: the active task)", type: "string" },
  }),
  description: "Have a review agent judge a task's change in a temporary copy; any doubt fails the review",
  examples: ["ari review", "ari review --agent codex --model gpt-5.5 --json"],
  json: true,
  name: "review",
  run: async (ctx) => {
    const report = await reviewTask(await projectRoot(), {
      agent: optionalText(ctx.args.agent, "--agent"),
      model: optionalText(ctx.args.model, "--model"),
      task: optionalText(ctx.args.task, "--task"),
    });
    ctx.output.result(report, renderReview);
    return report.ok ? undefined : FAILURE_EXIT_CODE;
  },
});

function renderReview(report: ReviewReport): string {
  const model = report.model === null ? "" : ` (${report.model})`;
  const head = `Review of "${report.task}" by ${report.agent}${model}: ${report.ok ? "pass" : "FAIL"}`;
  const findings = report.findings.map((finding) => `  - ${describeFinding(finding)}`);
  const problems = report.problems.map((problem) => `  ! ${problem}`);
  return [head, ...problems, ...findings].join("\n");
}
