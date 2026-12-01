import { args } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { DEFAULT_REPLAY_SINCE, type ReplayReport, replay as replayTasks } from "../../services/replay";
import { repositoryRoot } from "../../services/repo";

const FAILURE_EXIT_CODE = 1;

export const replay = defineCommand({
  name: "replay",
  description: "Re-run the checks of done tasks whose scope changed since a reference",
  args: args({ since: { default: DEFAULT_REPLAY_SINCE, description: "Reference to compare with", type: "string" } }),
  json: true,
  examples: ["ari replay", "ari replay --since origin/develop --json"],
  run: async (ctx) => {
    const report = await replayTasks(await repositoryRoot(process.cwd()), { since: ctx.args.since });
    ctx.output.result(report, renderReplay);
    return report.regressed.length === 0 ? undefined : FAILURE_EXIT_CODE;
  },
});

function renderReplay(report: ReplayReport): string {
  const header = `Replayed ${report.tasks.length} done tasks against ${report.since} (${report.changed} changed files)`;
  const lines = report.tasks.flatMap((task) => {
    if (task.ok) return [`ok ${task.task}`];
    const failing = task.checks.filter((check) => !check.ok);
    const cited = task.knowledge.length === 0 ? [] : [`  cited by: ${task.knowledge.join(", ")}`];
    return [
      `REGRESSED ${task.task}`,
      ...failing.flatMap((check) => [
        `  ${check.name} should ${check.expect}: ${check.command}`,
        indent(check.outputTail),
      ]),
      ...cited,
    ];
  });
  return [header, ...lines].join("\n");
}

function indent(text: string): string {
  return text
    .trimEnd()
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
}
