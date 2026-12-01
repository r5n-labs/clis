import { args, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import type { InvalidTask } from "../domain/next";
import type { TaskStatus } from "../domain/types";
import { createTask, listTasks, showTask, type TaskView } from "../services/workflow";
import { commaList, projectRoot, taskSummary } from "./shared";

type TaskRow = ReturnType<typeof taskSummary>;
type TaskList = { tasks: TaskRow[]; invalid: InvalidTask[] };

const STATUSES: readonly TaskStatus[] = ["draft", "ready", "active", "blocked", "done"];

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
    const created = await createTask(await projectRoot(), ctx.positionals.title, {
      pack: ctx.args.pack,
      scope: commaList(ctx.args.scope),
    });
    const result = { contractPath: created.contractPath, ...taskSummary(created.task) };
    ctx.output.result(
      result,
      ({ contractPath, id }) =>
        `Created task "${id}" at ${contractPath}\nComplete its scope, criteria and checks, then run 'ari ready ${id}'`,
    );
  },
});

export const list = defineCommand({
  args: args({
    status: { description: `Only these statuses, comma-separated (${STATUSES.join(",")})`, type: "string" },
  }),
  description: "List tasks and any unreadable contracts or records",
  examples: ["ari list", "ari list --status ready,active --json"],
  json: true,
  name: "list",
  run: async (ctx) => {
    const statuses = parseStatuses(ctx.args.status);
    const listing = await listTasks(await projectRoot(), statuses.length === 0 ? {} : { statuses });
    ctx.output.result({ invalid: listing.invalid, tasks: listing.tasks.map(taskSummary) }, renderList);
  },
});

export const show = defineCommand({
  description: "Show a task's contract, record and current stage",
  examples: ["ari show add-profile-inheritance --json"],
  json: true,
  name: "show",
  positionals: positionals({ id: { description: "Task id", required: true } }),
  run: async (ctx) => {
    const view = await showTask(await projectRoot(), ctx.positionals.id);
    ctx.output.result(view, renderShow);
  },
});

function parseStatuses(value: string | undefined): TaskStatus[] {
  return commaList(value).map((status) => {
    const known = STATUSES.find((candidate) => candidate === status);
    if (known !== undefined) return known;
    throw new UsageError(`Unknown status "${status}"`, `Choose from ${STATUSES.join(", ")}`);
  });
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
