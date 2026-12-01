import { args } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import type { NextAction } from "../domain/types";
import { plural } from "../services/evidence";
import { checkScope, type ScopeReport } from "../services/hooks/scope";
import { type FinishedStage, finishStage } from "../services/run-loop";
import { checkActive, next as nextAction } from "../services/workflow";
import { projectRoot, renderGates } from "./shared";

const FAILURE_EXIT_CODE = 1;

export const next = defineCommand({
  description: "Print the one next action",
  examples: ["ari next", "ari next --json"],
  json: true,
  name: "next",
  run: async (ctx) => {
    ctx.output.result(await nextAction(await projectRoot()), renderNext);
  },
});

export const check = defineCommand({
  description: "Evaluate the active task's current stage without recording an attempt",
  examples: ["ari check"],
  json: true,
  name: "check",
  run: async (ctx) => {
    const checked = await checkActive(await projectRoot());
    const result = {
      contractChanged: checked.contractChanged,
      gates: checked.gates,
      gatesChanged: checked.gatesChanged,
      ok: checked.ok,
      stage: checked.stage,
      task: checked.task.contract.id,
    };
    ctx.output.result(result, (report) => {
      const verdict = report.ok ? `Stage ${report.stage} passes` : `Stage ${report.stage} fails`;
      const frozen = [
        ...(report.contractChanged ? ["contract"] : []),
        ...(report.gatesChanged ? ["gates (its pack, test globs, regression setup or review command)"] : []),
      ];
      const changed = frozen.map(
        (what) =>
          `The ${what} changed since it was frozen; run 'ari amend ${report.task} --reason <text>' before 'ari done'`,
      );
      return [renderGates(report.gates), `${verdict} for "${report.task}"`, ...changed].join("\n");
    });
    return checked.ok ? undefined : FAILURE_EXIT_CODE;
  },
});

export const done = defineCommand({
  description: "Evaluate the current stage's gates, record evidence and advance",
  examples: ["ari done", "ari done --json"],
  json: true,
  name: "done",
  run: async (ctx) => {
    const finished = await finishStage(await projectRoot());
    const result = {
      attempts: finished.attempts,
      budget: finished.budget,
      gates: finished.gates,
      next: finished.next,
      outcome: finished.outcome,
      sleep: finished.sleep,
      stage: finished.stage,
      task: finished.task.contract.id,
    };
    ctx.output.result(result, renderDone);
    return finished.outcome === "done" || finished.outcome === "advanced" ? undefined : FAILURE_EXIT_CODE;
  },
});

export const scope = defineCommand({
  args: args({
    staged: { default: false, description: "Check only staged files (the pre-commit hook)", type: "boolean" },
  }),
  description: "Check that changed files lie inside the active task's scope",
  examples: ["ari scope", "ari scope --staged"],
  json: true,
  name: "scope",
  run: async (ctx) => {
    const report = await checkScope(await projectRoot(), { staged: ctx.args.staged });
    ctx.output.result(report, renderScope);
    return report.ok ? undefined : FAILURE_EXIT_CODE;
  },
});

function renderNext(action: NextAction): string {
  return [action.instruction, ...action.commands.map((command) => `  ${command}`)].join("\n");
}

function renderDone(
  result: Pick<FinishedStage, "attempts" | "budget" | "gates" | "next" | "outcome" | "stage"> & { task: string },
): string {
  switch (result.outcome) {
    case "done":
      return `Task "${result.task}" is done`;
    case "advanced":
      return `Stage ${result.stage} passed. Next stage ${result.next?.stage ?? ""}: ${result.next?.instruction ?? ""}`;
    case "failed":
      return [
        renderGates(result.gates.filter((gate) => !gate.ok)),
        `Stage ${result.stage} failed: attempt ${result.attempts} of ${result.budget}`,
      ].join("\n");
    case "blocked":
      return [
        renderGates(result.gates.filter((gate) => !gate.ok)),
        `Task "${result.task}" is blocked: attempt budget exhausted; a human answers with 'ari resolve ${result.task} --answer <text>'`,
      ].join("\n");
  }
}

function renderScope(report: ScopeReport): string {
  if (report.task === null) return report.ok ? "No active task; scope passes" : `Scope fails: ${report.reason ?? ""}`;
  if (report.ok) {
    const files = plural(report.checked.length, "changed file lies", "changed files lie");
    return `${report.checked.length} ${files} inside the scope of "${report.task}"`;
  }
  return [`${report.reason ?? ""}:`, ...report.outside.map((file) => `  ${file}`)].join("\n");
}
