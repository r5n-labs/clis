import { args, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { repositoryRoot } from "../../services/repo";
import { type VerifyMode, type VerifyReport, verify as verifyTasks } from "../../services/verify";

const FAILURE_EXIT_CODE = 1;

export const verify = defineCommand({
  name: "verify",
  description: "Re-evaluate the reproducible gates of done tasks against their evidence",
  args: args({
    all: { default: false, description: "Verify every done task", type: "boolean" },
    base: {
      description: "Verify tasks whose record changed between this reference and HEAD (CI mode)",
      type: "string",
    },
  }),
  json: true,
  examples: ["ari verify", "ari verify --base origin/develop", "ari verify --all --json"],
  run: async (ctx) => {
    const { all, base } = ctx.args;
    if (all && base !== undefined) throw new UsageError("--all and --base exclude each other", "Pass one of them");
    const mode: VerifyMode =
      base !== undefined ? { kind: "base", ref: base } : all ? { kind: "all" } : { kind: "local" };
    const report = await verifyTasks(await repositoryRoot(process.cwd()), mode);
    ctx.output.result(report, renderVerify);
    return report.failed.length === 0 ? undefined : FAILURE_EXIT_CODE;
  },
});

function renderVerify(report: VerifyReport): string {
  if (report.tasks.length === 0) return "No task to verify";
  return report.tasks
    .flatMap((task) => {
      const stage = task.stage === null ? "" : ` (${task.stage})`;
      const mismatches = task.gates
        .filter((gate) => !gate.ok)
        .flatMap((gate) => [
          `  ${gate.gate}: recorded ${verdict(gate.recorded)}, now ${verdict(gate.current)}`,
          ...gate.details.map((detail) => `    ${detail}`),
        ]);
      const problems = task.problems.map((problem) => `  ${problem}`);
      const empty = task.ok && task.gates.length === 0 ? " (no evidence to reproduce yet)" : "";
      return [`${task.ok ? "ok" : "FAILED"} ${task.task}${stage}${empty}`, ...problems, ...mismatches];
    })
    .join("\n");
}

function verdict(ok: boolean): string {
  return ok ? "passed" : "failed";
}
