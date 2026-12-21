import { Exit, errorMessage, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { startCommand } from "../domain/commands";
import { KNOWLEDGE_KINDS } from "../domain/knowledge";
import type { InvalidTask } from "../domain/next";
import type { Priority } from "../domain/priority";
import { isLocalId } from "../domain/quote";
import type { GateResult, KnowledgeEntry, KnowledgeKind, Task, TaskStatus } from "../domain/types";
import { TASK_STATUSES } from "../domain/types";
import { buildContext, type ContextPack } from "./context";
import type { ScaffoldedDesign } from "./design-scaffold";
import { addGlobalNote, addLocalNote, isKnowledgeKind } from "./knowledge";
import { type SupersededLink, supersedeEntry } from "./knowledge-supersede";
import { requireCommittable } from "./privacy-guard";
import { ledgerFromEnvironment } from "./run-ledger/ledger";
import { type FinishedStage, finishStage } from "./run-loop";
import { insideRun } from "./run-marker";
import { readConfig, readTask } from "./store";
import { addNote, blockTask, checkActive, createTask, listTasks, readyTask, startTask } from "./workflow";

export { TASK_STATUSES };
export type Reported<T> = { data: T; failed: boolean; warnings?: string[] };
export type TaskSummary = { id: string; title: string; pack: string; status: string };
export type TaskRow = TaskSummary & { priority?: Priority; labels?: string[] };
export type TaskList = { tasks: TaskRow[]; invalid: InvalidTask[] };
export type TaskListFilter = { statuses: readonly TaskStatus[]; labels?: readonly string[] };
export type NewTaskDocument = TaskSummary & { contractPath: string; designs?: ScaffoldedDesign[] };
export type ReadyDocument = { id: string; status: TaskStatus };
export type StartDocument = { base: string | null; id: string; instruction: string; stage: string };
export type BlockDocument = { id: string; question: string | null; status: TaskStatus; withheld?: string[] };
export type CheckDocument = {
  contractChanged: boolean;
  gates: GateResult[];
  gatesChanged: boolean;
  ok: boolean;
  stage: string;
  task: string;
};
export type DoneDocument = Pick<
  FinishedStage,
  "attempts" | "budget" | "gates" | "next" | "outcome" | "sleep" | "stage"
> & { task: string; snapshot?: string };
export type NoteDocument =
  | { target: "task"; task: string; index: number; at: string; text: string }
  | { target: "knowledge"; entry: KnowledgeEntry; superseded?: SupersededLink[]; ledger?: string; warnings?: string[] }
  | { target: "local"; entry: KnowledgeEntry };
export type NoteInput = {
  readText: () => Promise<string>;
  global: boolean;
  local?: boolean;
  kind?: string;
  scope?: readonly string[];
  supersedes?: string;
  force?: boolean;
};
export type NewTaskInput = {
  title: string;
  pack?: string;
  scope: readonly string[];
  priority?: Priority;
  labels?: readonly string[];
};

const DEFAULT_KIND: KnowledgeKind = "fact";

function taskSummary(task: Task): TaskSummary {
  return { id: task.contract.id, pack: task.contract.pack, status: task.record.status, title: task.contract.title };
}

function taskRow(task: Task): TaskRow {
  const { labels, priority } = task.contract;
  return {
    ...taskSummary(task),
    ...(priority === undefined ? {} : { priority }),
    ...(labels === undefined ? {} : { labels }),
  };
}

export async function listDocument(root: string, filter: TaskListFilter): Promise<TaskList> {
  const { labels, statuses } = filter;
  const listing = await listTasks(root, {
    ...(statuses.length === 0 ? {} : { statuses }),
    ...(labels === undefined ? {} : { labels }),
  });
  return { invalid: listing.invalid, tasks: listing.tasks.map(taskRow) };
}

export async function newTaskDocument(root: string, input: NewTaskInput): Promise<NewTaskDocument> {
  const created = await createTask(root, input.title, {
    labels: input.labels,
    pack: input.pack,
    priority: input.priority,
    scope: input.scope,
  });
  const designs = created.designs.length === 0 ? {} : { designs: created.designs };
  return { contractPath: created.contractPath, ...designs, ...taskSummary(created.task) };
}

export async function readyDocument(root: string, id: string): Promise<ReadyDocument> {
  const task = await readyTask(root, id);
  return { id: task.contract.id, status: task.record.status };
}

export async function startDocument(root: string, id: string): Promise<StartDocument> {
  const started = await startTask(root, id);
  const { record } = started.task;
  return { base: record.base, id: record.id, instruction: started.instruction, stage: started.stage };
}

export async function startDraftDocument(root: string, id: string): Promise<StartDocument> {
  const draft = readTask(root, id, readConfig(root)).task.record.status === "draft";
  if (draft) await readyTask(root, id);
  try {
    return await startDocument(root, id);
  } catch (error) {
    if (!draft) throw error;
    const stays = `(task "${id}" was made ready and stays ready)`;
    if (!(error instanceof Exit)) {
      const hint = `Run '${startCommand(id)}' again once the cause is fixed`;
      throw new Exit(`${errorMessage(error)} ${stays}`, hint, FAILURE_EXIT_CODE, { cause: error });
    }
    throw new Exit(`${error.message} ${stays}`, error.hint, error.exitCode, { cause: error, tag: error._tag });
  }
}

export async function blockDocument(root: string, id: string, reason: string): Promise<BlockDocument> {
  const task = await blockTask(root, id, reason);
  const withheld = task.withheld.length === 0 ? {} : { withheld: task.withheld };
  return { id: task.contract.id, question: task.record.question, status: task.record.status, ...withheld };
}

export async function checkDocument(root: string): Promise<Reported<CheckDocument>> {
  const checked = await checkActive(root, { ledger: await ledgerFromEnvironment(root, null) });
  const data = {
    contractChanged: checked.contractChanged,
    gates: checked.gates,
    gatesChanged: checked.gatesChanged,
    ok: checked.ok,
    stage: checked.stage,
    task: checked.task.contract.id,
  };
  return { data, failed: !checked.ok };
}

export async function doneDocument(root: string): Promise<Reported<DoneDocument> & { question: string | null }> {
  const finished = await finishStage(root, { ledger: await ledgerFromEnvironment(root, null) });
  const data = {
    attempts: finished.attempts,
    budget: finished.budget,
    gates: finished.gates,
    next: finished.next,
    outcome: finished.outcome,
    sleep: finished.sleep,
    stage: finished.stage,
    task: finished.task.contract.id,
    ...(finished.snapshot === null ? {} : { snapshot: finished.snapshot }),
  };
  const failed = finished.outcome !== "done" && finished.outcome !== "advanced";
  const warnings = finished.warnings.length === 0 ? {} : { warnings: finished.warnings };
  return { data, failed, question: finished.task.record.question, ...warnings };
}

export async function noteDocument(root: string, input: NoteInput): Promise<NoteDocument> {
  const { global, scope, supersedes } = input;
  const local = input.local === true;
  if (global && local) {
    throw new UsageError(
      "--global and --local exclude each other",
      "Pass --global for a committed entry or --local for one that stays in this clone",
    );
  }
  if (!global && !local && (input.kind !== undefined || scope !== undefined)) {
    throw new UsageError("--kind and --scope apply only to knowledge entries", "Add --global or --local, or drop them");
  }
  requireSupersedeUsage(input);
  const kind = givenKind(input.kind);
  const text = await input.readText();
  if (supersedes !== undefined) {
    const superseded = await supersedeEntry(root, supersedes, { kind, scope, text }, { force: input.force });
    return { target: "knowledge", ...superseded };
  }
  const draft = { kind: kind ?? DEFAULT_KIND, scope: [...(scope ?? [])], text };
  if (local) return { entry: await addLocalNote(root, draft), target: "local" };
  if (global) return { entry: await addGlobalNote(root, draft), target: "knowledge" };
  readConfig(root);
  await requireCommittable(root, [{ text, where: "The note" }]);
  const task = await addNote(root, text, { byRun: insideRun() });
  const index = task.record.notes.length - 1;
  const added = task.record.notes[index];
  return { at: added?.at ?? "", index, target: "task", task: task.contract.id, text: added?.text ?? text };
}

function requireSupersedeUsage(input: NoteInput): void {
  const { supersedes } = input;
  if (supersedes !== undefined && !input.global) {
    throw new UsageError(
      "--supersedes applies only with --global",
      "Add --global to correct a committed knowledge entry; archive a local entry with 'ari memory <id> --archive'",
    );
  }
  if (input.force === true && supersedes === undefined) {
    throw new UsageError(
      "--force applies only with --supersedes",
      "Add --supersedes <id> to replace a constraint or decision on purpose, or drop --force",
    );
  }
  if (supersedes === undefined || !isLocalId(supersedes)) return;
  throw new UsageError(
    `--supersedes names a committed entry, but "${supersedes}" is a local one`,
    "Archive a local entry with 'ari memory <id> --archive', and write the correction with 'ari note --local'",
  );
}

function givenKind(kind: string | undefined): KnowledgeKind | undefined {
  if (kind === undefined || isKnowledgeKind(kind)) return kind;
  throw new UsageError(`--kind must be one of ${KNOWLEDGE_KINDS.join(", ")}, got "${kind}"`, "Pass --kind fact");
}

export async function contextDocument(root: string, options: { id?: string; budget?: number }): Promise<ContextPack> {
  const { budget } = options;
  if (budget !== undefined && (!Number.isInteger(budget) || budget <= 0)) {
    throw new UsageError(`--budget must be a positive whole number of tokens, got ${budget}`, "Pass --budget 6000");
  }
  return buildContext(root, { budget, id: options.id });
}

export function parseStatuses(values: readonly string[]): TaskStatus[] {
  return values.map((status) => {
    const known = TASK_STATUSES.find((candidate) => candidate === status);
    if (known !== undefined) return known;
    throw new UsageError(`Unknown status "${status}"`, `Choose from ${TASK_STATUSES.join(", ")}`);
  });
}
