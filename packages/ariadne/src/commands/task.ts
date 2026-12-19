import { args, positionals, UsageError } from "@r5n/cli-core";
import { defineCommand } from "../define-command";
import { answerCommand, startCommand } from "../domain/commands";
import {
  DEFAULT_PRIORITY,
  isPriority,
  labelProblems,
  labelsOf,
  PRIORITIES,
  type Priority,
  priorityOf,
} from "../domain/priority";
import { isFlagDescription } from "../domain/privacy";
import type { ScaffoldedDesign } from "../services/design-scaffold";
import {
  blockDocument,
  listDocument,
  newTaskDocument,
  parseStatuses,
  readyDocument,
  startDraftDocument,
  TASK_STATUSES,
  type TaskList,
  type TaskRow,
} from "../services/documents";
import { splitGlobList } from "../services/knowledge";
import { readConfig } from "../services/store";
import { showTask, type TaskView } from "../services/workflow";
import { commaList, projectRoot } from "./shared";

type TaskMode = "new" | "ready" | "start" | "block";
type TaskFlags = {
  block?: string;
  label?: string;
  new?: string;
  pack?: string;
  priority?: string;
  ready?: boolean;
  scope?: string;
  start?: boolean;
  status?: string;
};

const MODE_FLAGS: Readonly<Record<TaskMode, string>> = {
  block: "--block",
  new: "--new",
  ready: "--ready",
  start: "--start",
};
const MODE_FORMS: Readonly<Record<TaskMode, string>> = {
  block: "ari task <id> --block <question>",
  new: "ari task --new <title>",
  ready: "ari task <id> --ready",
  start: "ari task <id> --start",
};
const LIST_FORM = "ari task [--status <list>] [--label <list>]";
const NEW_ONLY_FLAGS = [
  ["pack", "--pack"],
  ["scope", "--scope"],
  ["priority", "--priority"],
] as const satisfies readonly (readonly [keyof TaskFlags, string])[];

export const task = defineCommand({
  args: args({
    block: { description: "Block the task with this question for a person", type: "string" },
    label: {
      description:
        "With --new: labels, comma-separated; without an id or a mode: list only tasks with one of these labels",
      type: "string",
    },
    new: { description: "Create a task contract from this title", type: "string" },
    pack: { description: "With --new: the methodology pack (default: config.pack)", type: "string" },
    priority: {
      description: `With --new: the priority (${PRIORITIES.join(", ")}; default ${DEFAULT_PRIORITY})`,
      type: "string",
    },
    ready: { default: false, description: "Validate the draft contract and mark the task ready", type: "boolean" },
    scope: { description: "With --new: scope globs, comma-separated", type: "string" },
    start: {
      default: false,
      description: "Start the task in this worktree (a draft is made ready first), or adopt one no worktree holds",
      type: "boolean",
    },
    status: {
      description: `Without an id: list only these statuses, comma-separated (${TASK_STATUSES.join(",")})`,
      type: "string",
    },
  }),
  description: "List, show, create, ready, start and block tasks",
  examples: [
    "ari task",
    "ari task --status ready,active --json",
    "ari task --label ticket:tracker:ABC-123",
    "ari task add-profile-inheritance",
    'ari task --new "Add profile inheritance" --pack tdd --scope "src/profiles/**"',
    'ari task --new "Fix the login redirect" --priority high --label ticket:tracker:ABC-123',
    "ari task add-profile-inheritance --start",
    'ari task add-profile-inheritance --block "Should child profiles inherit secrets?"',
  ],
  json: true,
  name: "task",
  positionals: positionals({ id: { description: "Task id (default: list the tasks)" } }),
  run: async (ctx) => {
    const flags: TaskFlags = ctx.args;
    const { id } = ctx.positionals;
    const mode = taskMode(flags, id);
    const root = await projectRoot();
    if (mode === null) {
      if (id !== undefined) {
        ctx.output.result(await showTask(root, id), renderShow);
        return;
      }
      const labels = flags.label === undefined ? {} : { labels: parseLabels(flags.label) };
      ctx.output.result(
        await listDocument(root, { statuses: parseStatuses(commaList(flags.status)), ...labels }),
        renderList,
      );
      return;
    }
    const target = id ?? "";
    switch (mode) {
      case "new": {
        const result = await newTaskDocument(root, {
          ...(flags.label === undefined ? {} : { labels: parseLabels(flags.label) }),
          pack: flags.pack,
          ...(flags.priority === undefined ? {} : { priority: parsePriority(flags.priority) }),
          scope: flags.scope === undefined ? [] : splitGlobList(flags.scope),
          title: flags.new ?? "",
        });
        ctx.output.result(result, ({ contractPath, designs, id: created }) =>
          [
            `Created task "${created}" at ${contractPath}`,
            ...(designs ?? []).map(renderDesign),
            `Complete its scope, criteria and checks, then run '${startCommand(created)}'`,
            commitHint(created, readConfig(root).run.branch),
          ].join("\n"),
        );
        return;
      }
      case "ready":
        ctx.output.result(
          await readyDocument(root, target),
          ({ id: ready }) =>
            `Task "${ready}" is ready; run '${startCommand(ready)}'\n${commitHint(ready, readConfig(root).run.branch)}`,
        );
        return;
      case "start":
        ctx.output.result(
          await startDraftDocument(root, target),
          ({ id: started, instruction, stage }) =>
            `Task "${started}" is active at stage ${stage}\n${instruction}\nThen: ari check, ari done`,
        );
        return;
      case "block": {
        const blocked = await blockDocument(root, target, flags.block ?? "");
        if (!ctx.json) process.stderr.write(withheldWarnings(blocked.withheld ?? []));
        ctx.output.result(blocked, ({ id }) => `Task "${id}" is blocked; a person answers with '${answerCommand(id)}'`);
        return;
      }
    }
  },
});

function withheldWarnings(withheld: readonly string[]): string {
  const kinds = withheld.filter(isFlagDescription);
  const local = withheld.filter((item) => !isFlagDescription(item));
  const warnings = [
    local.length === 0
      ? null
      : `warning: the question held local knowledge (${local.join("; ")}), so ari recorded <local text> or <local id> in its place`,
    kinds.length === 0
      ? null
      : `warning: the question held private data (${kinds.join("; ")}), so ari recorded <redacted KIND> or ~ in its place`,
  ];
  return warnings.flatMap((warning) => (warning === null ? [] : [`${warning}\n`])).join("");
}

function taskMode(flags: TaskFlags, id: string | undefined): TaskMode | null {
  const modes = (Object.keys(MODE_FLAGS) as TaskMode[]).filter((mode) => modeGiven(flags, mode));
  const [mode, second] = modes;
  if (second !== undefined && mode !== undefined) {
    throw new UsageError(
      `${MODE_FLAGS[mode]} and ${MODE_FLAGS[second]} exclude each other`,
      `Pass at most one of ${Object.values(MODE_FLAGS).join(", ")}, as in '${MODE_FORMS[mode]}'`,
    );
  }
  if (flags.status !== undefined && (mode !== undefined || id !== undefined)) {
    throw new UsageError("--status filters the list of tasks", `Run '${LIST_FORM}' without an id or a mode`);
  }
  if (flags.label !== undefined && (id !== undefined || (mode !== undefined && mode !== "new"))) {
    throw new UsageError(
      "--label goes with --new or filters the list of tasks",
      `Run 'ari task --new <title> --label <list>' or '${LIST_FORM}' without an id`,
    );
  }
  const extra = NEW_ONLY_FLAGS.find(([key]) => flags[key] !== undefined)?.[1] ?? null;
  if (extra !== null && mode !== "new") {
    throw new UsageError(`${extra} applies only with --new`, `Run 'ari task --new <title> ${extra} <value>'`);
  }
  if (mode === undefined) return null;
  if (mode === "new") {
    if (id !== undefined) throw new UsageError("--new takes a title, not a task id", `Run '${MODE_FORMS.new}'`);
    requireText(flags.new, mode);
    return mode;
  }
  if (id === undefined) throw new UsageError(`${MODE_FLAGS[mode]} needs a task id`, `Run '${MODE_FORMS[mode]}'`);
  if (mode === "block") requireText(flags.block, mode);
  return mode;
}

function modeGiven(flags: TaskFlags, mode: TaskMode): boolean {
  switch (mode) {
    case "new":
      return flags.new !== undefined;
    case "block":
      return flags.block !== undefined;
    case "ready":
      return flags.ready === true;
    case "start":
      return flags.start === true;
  }
}

function requireText(value: string | undefined, mode: TaskMode): void {
  if (value !== undefined && value.trim().length > 0) return;
  throw new UsageError(`${MODE_FLAGS[mode]} needs a non-empty text`, `Run '${MODE_FORMS[mode]}'`);
}

function parsePriority(value: string): Priority {
  if (isPriority(value)) return value;
  throw new UsageError(`Unknown priority "${value}"`, `Choose from ${PRIORITIES.join(", ")}`);
}

function parseLabels(value: string): string[] {
  const labels = commaList(value);
  if (labels.length === 0) throw new UsageError("--label needs at least one label", "Pass --label <label>[,<label>]");
  const problems = labelProblems(labels);
  if (problems.length === 0) return labels;
  throw new UsageError(`--label is invalid: ${problems.join("; ")}`, "Pass distinct labels without whitespace");
}

function commitHint(id: string, branch: string): string {
  return `'ari run --all' runs only committed tasks: commit .ari/tasks/${id}.md and .ari/tasks/${id}.json on this branch (merge ${branch} into it first if it holds work you have not merged), and the next run carries them onto ${branch}`;
}

function renderDesign({ created, path }: ScaffoldedDesign): string {
  return created ? `Wrote the design template to ${path}` : `Kept the existing design at ${path}`;
}

function renderList(listing: TaskList): string {
  if (listing.tasks.length === 0 && listing.invalid.length === 0) return 'No tasks yet. Run ari task --new "<title>"';
  const rows = listing.tasks.map((item) => `${item.id}  ${item.status}  ${item.pack}  ${item.title}${rowMarks(item)}`);
  const broken = listing.invalid.map((item) => `${item.id}  unreadable  ${item.problem}`);
  return [...rows, ...broken].join("\n");
}

function rowMarks(row: TaskRow): string {
  const marks = [
    ...(priorityOf(row) === DEFAULT_PRIORITY ? [] : [`priority ${priorityOf(row)}`]),
    ...(labelsOf(row).length === 0 ? [] : [`labels ${labelsOf(row).join(", ")}`]),
  ];
  return marks.length === 0 ? "" : `  [${marks.join("; ")}]`;
}

function renderShow(view: TaskView): string {
  const { contract, record } = view.task;
  const stage = view.stage === null ? [] : [`Stage: ${view.stage}${view.active ? " (active here)" : ""}`];
  const instruction = view.instruction === null ? [] : [`Instruction: ${view.instruction}`];
  const question = record.question === null ? [] : [`Question: ${record.question}`];
  const priority = priorityOf(contract) === DEFAULT_PRIORITY ? [] : [`Priority: ${priorityOf(contract)}`];
  const labels = labelsOf(contract).length === 0 ? [] : [`Labels: ${labelsOf(contract).join(", ")}`];
  return [
    `${contract.id}: ${contract.title}`,
    `Status: ${record.status}  Pack: ${contract.pack}  Attempts: ${record.attempts}/${contract.budget.attempts}`,
    ...stage,
    ...instruction,
    ...question,
    ...priority,
    ...labels,
    `Scope: ${contract.scope.join(", ") || "none"}`,
    ...contract.criteria.map((criterion) => `${criterion.id}: ${criterion.text} [${criterion.checks.join(", ")}]`),
    ...contract.checks.map((check) => `check ${check.name} (expect ${check.expect}): ${check.run}`),
  ].join("\n");
}
