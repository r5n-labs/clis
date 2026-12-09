import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import type { ScaffoldedDesign } from "../services/design-scaffold";
import { listDocument, newTaskDocument, parseStatuses, TASK_STATUSES, type TaskList } from "../services/documents";
import { splitGlobList } from "../services/knowledge";
import { showTask, type TaskView } from "../services/workflow";
import { commaList, projectRoot } from "./shared";

export const newTask = defineCommand({
  args: args({
    pack: { description: "Methodology pack (defaults to config.pack)", type: "string" },
    scope: { description: "Scope globs, comma-separated", type: "string" },
  }),
  description: "Create a task contract from a title",
  examples: ['ari new "Add profile inheritance" --pack tdd --scope "src/profiles/**"'],
  json: true,
  name: "new",
  positionals: positionals({ title: { description: "Task title", required: true } }),
  run: async (ctx) => {
    const result = await newTaskDocument(await projectRoot(), {
      pack: ctx.args.pack,
      scope: ctx.args.scope === undefined ? [] : splitGlobList(ctx.args.scope),
      title: ctx.positionals.title,
    });
    ctx.output.result(result, ({ contractPath, designs, id }) =>
      [
        `Created task "${id}" at ${contractPath}`,
        ...(designs ?? []).map(renderDesign),
        `Complete its scope, criteria and checks, then run 'ari ready ${id}'`,
      ].join("\n"),
    );
  },
});

export const list = defineCommand({
  args: args({
    status: { description: `Only these statuses, comma-separated (${TASK_STATUSES.join(",")})`, type: "string" },
  }),
  description: "List tasks and any unreadable contracts or records",
  examples: ["ari list", "ari list --status ready,active --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    const statuses = parseStatuses(commaList(ctx.args.status));
    ctx.output.result(await listDocument(await projectRoot(), statuses), renderList);
  },
});

export const show = defineCommand({
  description: "Show a task's contract, record and current stage",
  examples: ["ari show add-profile-inheritance --json"],
  json: true,
  name: "show",
  positionals: positionals({ id: { description: "Task id", required: true } }),
  run: async (ctx) => {
    ctx.output.result(await showTask(await projectRoot(), ctx.positionals.id), renderShow);
  },
});

function renderDesign({ created, path }: ScaffoldedDesign): string {
  return created ? `Wrote the design template to ${path}` : `Kept the existing design at ${path}`;
}

function renderList(listing: TaskList): string {
  if (listing.tasks.length === 0 && listing.invalid.length === 0) return 'No tasks yet. Run ari new "<title>"';
  const rows = listing.tasks.map((task) => `${task.id}  ${task.status}  ${task.pack}  ${task.title}`);
  const broken = listing.invalid.map((task) => `${task.id}  unreadable  ${task.problem}`);
  return [...rows, ...broken].join("\n");
}

function renderShow(view: TaskView): string {
  const { contract, record } = view.task;
  const stage = view.stage === null ? [] : [`Stage: ${view.stage}${view.active ? " (active here)" : ""}`];
  const instruction = view.instruction === null ? [] : [`Instruction: ${view.instruction}`];
  const question = record.question === null ? [] : [`Question: ${record.question}`];
  return [
    `${contract.id}: ${contract.title}`,
    `Status: ${record.status}  Pack: ${contract.pack}  Attempts: ${record.attempts}/${contract.budget.attempts}`,
    ...stage,
    ...instruction,
    ...question,
    `Scope: ${contract.scope.join(", ") || "none"}`,
    ...contract.criteria.map((criterion) => `${criterion.id}: ${criterion.text} [${criterion.checks.join(", ")}]`),
    ...contract.checks.map((check) => `check ${check.name} (expect ${check.expect}): ${check.run}`),
  ].join("\n");
}
