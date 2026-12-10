import { args, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { acceptCommand, answerCommand } from "../domain/commands";
import { unavailableProblems } from "../domain/outcomes";
import type { NextAction } from "../domain/types";
import { checkDocument, type DoneDocument, doneDocument } from "../services/documents";
import { plural } from "../services/evidence";
import { checkScope, type ScopeReport } from "../services/hooks/scope";
import { next as nextAction } from "../services/workflow";
import { projectRoot, renderGates } from "./shared";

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
    const checked = await checkDocument(await projectRoot());
    ctx.output.result(checked.data, (report) => {
      const verdict = report.ok ? `Stage ${report.stage} passes` : `Stage ${report.stage} fails`;
      const frozen = [
        ...(report.contractChanged ? ["contract"] : []),
        ...(report.gatesChanged ? ["gates (its pack, test globs, regression setup or review command)"] : []),
      ];
      const changed = frozen.map(
        (what) =>
          `The ${what} changed since it was frozen; ask a person to accept the change ('${acceptCommand(report.task)}') before 'ari done'`,
      );
      return [renderGates(report.gates), `${verdict} for "${report.task}"`, ...changed].join("\n");
    });
    return checked.failed ? FAILURE_EXIT_CODE : undefined;
  },
});

export const done = defineCommand({
  description:
    "Evaluate the current stage's gates, record evidence and advance; waiting for a person or for a reviewer's verdict spends no attempt",
  examples: ["ari done", "ari done --json"],
  json: true,
  name: "done",
  run: async (ctx) => {
    const root = await projectRoot();
    const finished = await doneDocument(root);
    for (const warning of finished.warnings ?? []) process.stderr.write(`${warning}\n`);
    ctx.output.result(finished.data, (result) => renderDone(result, { question: finished.question, root }));
    return finished.failed ? FAILURE_EXIT_CODE : undefined;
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
  tier: "internal",
});

function renderNext(action: NextAction): string {
  return [action.instruction, ...action.commands.map((command) => `  ${command}`)].join("\n");
}

type DoneContext = { question: string | null; root: string };

function renderDone(result: DoneDocument, context: DoneContext): string {
  const saved = result.snapshot === undefined ? [] : [`Snapshot ${result.snapshot} saved`];
  return [renderOutcome(result, context), ...saved].join("\n");
}

function renderOutcome(result: DoneDocument, { question, root }: DoneContext): string {
  const failing = renderGates(result.gates.filter((gate) => !gate.ok));
  switch (result.outcome) {
    case "done":
      return `Task "${result.task}" is done`;
    case "advanced":
      return `Stage ${result.stage} passed. Next stage ${result.next?.stage ?? ""}: ${result.next?.instruction ?? ""}`;
    case "failed":
      return [failing, `Stage ${result.stage} failed: attempt ${result.attempts} of ${result.budget}`].join("\n");
    case "blocked":
      return [
        failing,
        `Task "${result.task}" is blocked: ${question ?? "no question was recorded"}; a person answers with '${answerCommand(result.task)}'`,
      ].join("\n");
    case "waiting":
      return [
        failing,
        `Stage ${result.stage} of ${result.task} waits for a person: ask a person to run 'ari approve ${result.task}' in ${root}. No attempt was spent; stop here.`,
      ].join("\n");
    case "unavailable":
      return [
        failing,
        `No agent gave a verdict: ${unavailableProblems(result.gates).join("; ")}. Nothing was recorded and no attempt was spent. Run 'ari done' again later.`,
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
