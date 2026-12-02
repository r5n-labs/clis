import { UsageError } from "@r5n/cli-core";
import { KNOWLEDGE_KINDS } from "../domain/knowledge";
import type { InvalidTask } from "../domain/next";
import type { GateResult, KnowledgeEntry, KnowledgeKind, NextAction, Task, TaskStatus } from "../domain/types";
import { buildContext, type ContextPack } from "./context";
import type { ScaffoldedDesign } from "./design-scaffold";
import { addGlobalNote, isKnowledgeKind, type KnowledgeSearch, searchKnowledge } from "./knowledge";
import { type FinishedStage, finishStage } from "./run-loop";
import { listSnapshots, type SnapshotListing, type SnapshotView, showSnapshot } from "./snapshots/query";
import { type SaveResult, saveSnapshot } from "./snapshots/save";
import {
  addNote,
  blockTask,
  checkActive,
  createTask,
  listTasks,
  next,
  readyTask,
  showTask,
  startTask,
  type TaskView,
} from "./workflow";

export type Reported<T> = { data: T; failed: boolean; warnings?: string[] };
export type TaskSummary = { id: string; title: string; pack: string; status: string };
export type TaskList = { tasks: TaskSummary[]; invalid: InvalidTask[] };
export type NewTaskDocument = TaskSummary & { contractPath: string; designs?: ScaffoldedDesign[] };
export type ReadyDocument = { id: string; status: TaskStatus };
export type StartDocument = { base: string | null; id: string; instruction: string; stage: string };
export type BlockDocument = { id: string; question: string | null; status: TaskStatus };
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
  | { target: "knowledge"; entry: KnowledgeEntry };
export type NoteInput = { text: string; global: boolean; kind?: string; scope?: readonly string[] };
export type NewTaskInput = { title: string; pack?: string; scope: readonly string[] };
export type SnapshotInput = { task?: string; reason?: string };

export const TASK_STATUSES: readonly TaskStatus[] = ["draft", "ready", "active", "blocked", "done"];

const DEFAULT_KIND: KnowledgeKind = "fact";

export function taskSummary(task: Task): TaskSummary {
  return { id: task.contract.id, pack: task.contract.pack, status: task.record.status, title: task.contract.title };
}

export async function nextDocument(root: string): Promise<NextAction> {
  return next(root);
}

export async function listDocument(root: string, statuses: readonly TaskStatus[]): Promise<TaskList> {
  const listing = await listTasks(root, statuses.length === 0 ? {} : { statuses });
  return { invalid: listing.invalid, tasks: listing.tasks.map(taskSummary) };
}

export async function showDocument(root: string, id: string): Promise<TaskView> {
  return showTask(root, id);
}

export async function newTaskDocument(root: string, input: NewTaskInput): Promise<NewTaskDocument> {
  const created = await createTask(root, input.title, { pack: input.pack, scope: input.scope });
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

export async function blockDocument(root: string, id: string, reason: string): Promise<BlockDocument> {
  const task = await blockTask(root, id, reason);
  return { id: task.contract.id, question: task.record.question, status: task.record.status };
}

export async function checkDocument(root: string): Promise<Reported<CheckDocument>> {
  const checked = await checkActive(root);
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

export async function doneDocument(root: string): Promise<Reported<DoneDocument>> {
  const finished = await finishStage(root);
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
  const warnings = finished.snapshotWarning === null ? [] : [finished.snapshotWarning];
  const failed = finished.outcome !== "done" && finished.outcome !== "advanced";
  return { data, failed, ...(warnings.length === 0 ? {} : { warnings }) };
}

export async function noteDocument(root: string, input: NoteInput): Promise<NoteDocument> {
  const { global, kind, scope, text } = input;
  if (!global && (kind !== undefined || scope !== undefined)) {
    throw new UsageError("--kind and --scope apply only to knowledge entries", "Add --global, or drop them");
  }
  const entryKind = kind ?? DEFAULT_KIND;
  if (!isKnowledgeKind(entryKind)) {
    throw new UsageError(`--kind must be one of ${KNOWLEDGE_KINDS.join(", ")}, got "${entryKind}"`, "Pass --kind fact");
  }
  if (global) {
    const entry = await addGlobalNote(root, { kind: entryKind, scope: [...(scope ?? [])], text });
    return { entry, target: "knowledge" };
  }
  const task = await addNote(root, text);
  const index = task.record.notes.length - 1;
  const added = task.record.notes[index];
  return { at: added?.at ?? "", index, target: "task", task: task.contract.id, text: added?.text ?? text };
}

export async function contextDocument(root: string, options: { id?: string; budget?: number }): Promise<ContextPack> {
  const { budget } = options;
  if (budget !== undefined && (!Number.isInteger(budget) || budget <= 0)) {
    throw new UsageError(`--budget must be a positive whole number of tokens, got ${budget}`, "Pass --budget 6000");
  }
  return buildContext(root, { budget, id: options.id });
}

export function knowledgeSearchDocument(root: string, query: string, all: boolean): KnowledgeSearch {
  return searchKnowledge(root, query, { all });
}

export async function snapshotDocument(root: string, input: SnapshotInput): Promise<SaveResult> {
  return saveSnapshot(root, input);
}

export async function snapshotListDocument(root: string, task?: string): Promise<SnapshotListing> {
  return listSnapshots(root, { task });
}

export async function snapshotShowDocument(root: string, id: string): Promise<SnapshotView> {
  return showSnapshot(root, id);
}

export function parseStatuses(values: readonly string[]): TaskStatus[] {
  return values.map((status) => {
    const known = TASK_STATUSES.find((candidate) => candidate === status);
    if (known !== undefined) return known;
    throw new UsageError(`Unknown status "${status}"`, `Choose from ${TASK_STATUSES.join(", ")}`);
  });
}
