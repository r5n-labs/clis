import { args, FAILURE_EXIT_CODE, log } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { argusLines } from "../services/review/argus-evidence";
import { type ReviewReport, reviewTask } from "../services/review/command";
import { describeFinding } from "../services/review/verdict";
import { modelOption, optionalText, projectRoot } from "./shared";

export const review = defineCommand({
  args: args({
    agent: {
      description: "Review agent from config.agents (default: routing.review, then review.agent)",
      type: "string",
    },
    argus: {
      description:
        "Add (--argus, fails when argus cannot answer) or leave out (--no-argus) argus candidates; see review.argus",
      type: "boolean",
    },
    argusVerdicts: {
      description:
        "Send the review agent's answers about argus candidates back to argus (--argus-verdicts, fails when argus cannot answer) or not (--no-argus-verdicts); see review.argus.verdicts",
      type: "boolean",
    },
    model: { description: "Model for the review agent", type: "string" },
    task: { description: "Task id (default: the active task)", type: "string" },
  }),
  description: "Have a review agent judge a task's change in a temporary copy; any doubt fails the review",
  examples: [
    "ari review",
    "ari review --agent codex --model gpt-5.5 --json",
    "ari review --argus",
    "ari review --argus-verdicts",
  ],
  json: true,
  name: "review",
  tier: "advanced",
  run: async (ctx) => {
    const report = await reviewTask(await projectRoot(), {
      agent: optionalText(ctx.args.agent, "--agent"),
      argus: ctx.args.argus,
      argusVerdicts: ctx.args.argusVerdicts,
      model: modelOption(ctx.args.model, "--model"),
      notify: (message) => log.info(message),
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
  const argus = (report.argus === undefined ? [] : argusLines(report.argus)).map((line) => `  ~ ${line}`);
  return [head, ...problems, ...argus, ...findings].join("\n");
}
