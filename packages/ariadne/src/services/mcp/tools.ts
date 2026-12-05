import { KNOWLEDGE_KINDS } from "../../domain/knowledge";
import {
  readBoolean,
  readEnum,
  readList,
  readNonEmptyString,
  readObject,
  readOptional,
  readPositiveInteger,
  readString,
  type UnknownRecord,
} from "../../domain/validate";
import {
  blockDocument,
  checkDocument,
  contextDocument,
  doneDocument,
  listDocument,
  newTaskDocument,
  noteDocument,
  type Reported,
  readyDocument,
  startDocument,
  TASK_STATUSES,
} from "../documents";
import { searchKnowledge } from "../knowledge";
import { listSnapshots, showSnapshot } from "../snapshots/query";
import { saveSnapshot } from "../snapshots/save";
import { next, showTask } from "../workflow";

export type JsonSchema = Record<string, unknown>;
export type ToolAnnotations = { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean };
export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchema;
  annotations: ToolAnnotations;
  call(root: string, args: UnknownRecord): Promise<Reported<unknown>>;
};

type Properties = Record<string, JsonSchema>;
type ToolSpec = Omit<McpTool, "inputSchema"> & { properties: Properties; required?: readonly string[] };

const ARGUMENTS = "arguments";
const READ_ONLY: ToolAnnotations = { destructiveHint: false, readOnlyHint: true };
const ADDITIVE: ToolAnnotations = { destructiveHint: false, readOnlyHint: false };
const IDEMPOTENT: ToolAnnotations = { destructiveHint: false, idempotentHint: true, readOnlyHint: false };
const RUNS_CHECKS: ToolAnnotations = { readOnlyHint: false };
const TASK_ID: JsonSchema = { description: "Task id", type: "string" };
const STRING_LIST: JsonSchema = { items: { type: "string" }, type: "array" };

function tool(spec: ToolSpec): McpTool {
  const { properties, required = [], ...rest } = spec;
  const inputSchema = {
    additionalProperties: false,
    properties,
    ...(required.length === 0 ? {} : { required: [...required] }),
    type: "object",
  };
  return { ...rest, inputSchema };
}

function reported<T>(data: T): Reported<T> {
  return { data, failed: false };
}

function input(args: UnknownRecord, properties: Properties): UnknownRecord {
  return readObject(args, ARGUMENTS, Object.keys(properties));
}

function text(value: unknown, key: string): string {
  return readNonEmptyString(value, `${ARGUMENTS}.${key}`);
}

function optionalList(value: unknown, key: string): string[] | undefined {
  return value === undefined ? undefined : readList(value, `${ARGUMENTS}.${key}`, readString);
}

const noArguments: Properties = {};
const idArgument: Properties = { id: TASK_ID };
const listArguments: Properties = {
  status: { ...STRING_LIST, description: "Only tasks with these statuses", items: { enum: TASK_STATUSES } },
};
const newArguments: Properties = {
  pack: { description: "Methodology pack (defaults to config.pack)", type: "string" },
  scope: { ...STRING_LIST, description: "Globs of the files the task may change" },
  title: { description: "Task title", type: "string" },
};
const noteArguments: Properties = {
  global: { description: "Write a project knowledge entry instead of a task note", type: "boolean" },
  kind: { description: "Knowledge entry kind, with global", enum: KNOWLEDGE_KINDS },
  scope: { ...STRING_LIST, description: "Globs the knowledge entry applies to, with global" },
  text: { description: "The note", type: "string" },
};
const contextArguments: Properties = {
  budget: { description: "Token budget (default: context.budget)", minimum: 1, type: "integer" },
  id: { description: "Task id (default: the active task)", type: "string" },
};
const snapshotArguments: Properties = {
  reason: { description: "Why the snapshot is taken, for example 'design ready'", type: "string" },
  task: { description: "Task id (default: the active task)", type: "string" },
};
const snapshotListArguments: Properties = { task: { description: "Only the entries of this task", type: "string" } };
const snapshotShowArguments: Properties = {
  id: { description: "Snapshot id, as ari_snapshot_list shows it", type: "string" },
};
const blockArguments: Properties = { id: TASK_ID, reason: { description: "The question for a human", type: "string" } };
const searchArguments: Properties = {
  all: { description: "Include archived entries", type: "boolean" },
  query: { description: "Words to search for", type: "string" },
};

export const MCP_TOOLS: readonly McpTool[] = [
  tool({
    annotations: READ_ONLY,
    call: async (root, args) => {
      input(args, noArguments);
      return reported(await next(root));
    },
    description:
      "Start here: the one next action for this repository's Ariadne tasks. Loop: ari_next, change only files in the task's scope, ari_check, then ari_done until it passes.",
    name: "ari_next",
    properties: noArguments,
    title: "Next action",
  }),
  tool({
    annotations: READ_ONLY,
    call: async (root, args) => {
      const raw = input(args, listArguments);
      const statuses = readOptional(raw.status, [], (value) =>
        readList(value, `${ARGUMENTS}.status`, (item, path) => readEnum(TASK_STATUSES, item, path)),
      );
      return reported(await listDocument(root, statuses));
    },
    description: "List tasks (id, title, pack, status) and contracts or records that cannot be read.",
    name: "ari_list",
    properties: listArguments,
    title: "List tasks",
  }),
  tool({
    annotations: READ_ONLY,
    call: async (root, args) => reported(await showTask(root, text(input(args, idArgument).id, "id"))),
    description: "Show a task's contract, record, current stage and stage instruction.",
    name: "ari_show",
    properties: idArgument,
    required: ["id"],
    title: "Show task",
  }),
  tool({
    annotations: ADDITIVE,
    call: async (root, args) => {
      const raw = input(args, newArguments);
      const pack = raw.pack === undefined ? undefined : text(raw.pack, "pack");
      const scope = optionalList(raw.scope, "scope") ?? [];
      return reported(await newTaskDocument(root, { pack, scope, title: text(raw.title, "title") }));
    },
    description:
      "Create a draft task contract from a title. Then edit .ari/tasks/<id>.md (scope, criteria bound to checks) and call ari_ready.",
    name: "ari_new",
    properties: newArguments,
    required: ["title"],
    title: "New task",
  }),
  tool({
    annotations: ADDITIVE,
    call: async (root, args) => reported(await readyDocument(root, text(input(args, idArgument).id, "id"))),
    description: "Validate a draft contract, its pack and its dependencies, and mark it ready.",
    name: "ari_ready",
    properties: idArgument,
    required: ["id"],
    title: "Ready task",
  }),
  tool({
    annotations: ADDITIVE,
    call: async (root, args) => reported(await startDocument(root, text(input(args, idArgument).id, "id"))),
    description:
      "Start a ready task in this worktree (needs no uncommitted changes outside .ari/), or adopt an active task no worktree holds.",
    name: "ari_start",
    properties: idArgument,
    required: ["id"],
    title: "Start task",
  }),
  tool({
    annotations: RUNS_CHECKS,
    call: async (root, args) => {
      input(args, noArguments);
      return checkDocument(root);
    },
    description:
      "Evaluate the active task's current stage gates without recording an attempt. isError is true while a gate fails.",
    name: "ari_check",
    properties: noArguments,
    title: "Check stage",
  }),
  tool({
    annotations: RUNS_CHECKS,
    call: async (root, args) => {
      input(args, noArguments);
      return doneDocument(root);
    },
    description:
      "Finish the current stage: run its gates, record the evidence and advance. isError is true when a gate fails; a failure uses an attempt, so run ari_check first.",
    name: "ari_done",
    properties: noArguments,
    title: "Finish stage",
  }),
  tool({
    annotations: ADDITIVE,
    call: async (root, args) => {
      const raw = input(args, noteArguments);
      const global = readOptional(raw.global, false, (value) => readBoolean(value, `${ARGUMENTS}.global`));
      const kind = raw.kind === undefined ? undefined : readEnum(KNOWLEDGE_KINDS, raw.kind, `${ARGUMENTS}.kind`);
      const scope = optionalList(raw.scope, "scope");
      return reported(await noteDocument(root, { global, kind, scope, text: text(raw.text, "text") }));
    },
    description:
      "Record a learning: a note on the active task, or with global a project knowledge entry (kind fact, decision, constraint, pattern or gotcha).",
    name: "ari_note",
    properties: noteArguments,
    required: ["text"],
    title: "Add note",
  }),
  tool({
    annotations: READ_ONLY,
    call: async (root, args) => {
      const raw = input(args, contextArguments);
      const id = raw.id === undefined ? undefined : text(raw.id, "id");
      const budget = raw.budget === undefined ? undefined : readPositiveInteger(raw.budget, `${ARGUMENTS}.budget`);
      return reported(await contextDocument(root, { budget, id }));
    },
    description: "The task's context pack: contract, last failure, constraints, notes and knowledge within a budget.",
    name: "ari_context",
    properties: contextArguments,
    title: "Task context",
  }),
  tool({
    annotations: ADDITIVE,
    call: async (root, args) => {
      const raw = input(args, blockArguments);
      return reported(await blockDocument(root, text(raw.id, "id"), text(raw.reason, "reason")));
    },
    description:
      "Block the active task with a question for a human when the contract is wrong or you are stuck. Only a human answers it.",
    name: "ari_block",
    properties: blockArguments,
    required: ["id", "reason"],
    title: "Block task",
  }),
  tool({
    annotations: READ_ONLY,
    call: async (root, args) => {
      const raw = input(args, searchArguments);
      const all = readOptional(raw.all, false, (value) => readBoolean(value, `${ARGUMENTS}.all`));
      return reported(searchKnowledge(root, text(raw.query, "query"), { all }));
    },
    description: "Search the project's knowledge entries, ranked with BM25.",
    name: "ari_knowledge_search",
    properties: searchArguments,
    required: ["query"],
    title: "Search knowledge",
  }),
  tool({
    annotations: IDEMPOTENT,
    call: async (root, args) => {
      const raw = input(args, snapshotArguments);
      const task = raw.task === undefined ? undefined : text(raw.task, "task");
      const reason = raw.reason === undefined ? undefined : text(raw.reason, "reason");
      return reported(await saveSnapshot(root, { reason, task }));
    },
    description:
      "Save the plan (contract, stage, design files, notes) and the context pack of a task before a risky change or when a design is ready. Writes nothing when nothing changed since the last snapshot. Restoring one is for humans only.",
    name: "ari_snapshot",
    properties: snapshotArguments,
    title: "Save snapshot",
  }),
  tool({
    annotations: READ_ONLY,
    call: async (root, args) => {
      const raw = input(args, snapshotListArguments);
      const task = raw.task === undefined ? undefined : text(raw.task, "task");
      return reported(await listSnapshots(root, { task }));
    },
    description: "List the saved snapshots and restores, oldest first, optionally of one task.",
    name: "ari_snapshot_list",
    properties: snapshotListArguments,
    title: "List snapshots",
  }),
  tool({
    annotations: READ_ONLY,
    call: async (root, args) => reported(await showSnapshot(root, text(input(args, snapshotShowArguments).id, "id"))),
    description:
      "Show a snapshot: its plan summary, design files and the context pack it saved. Use it after a reset or compaction to get back what you knew.",
    name: "ari_snapshot_show",
    properties: snapshotShowArguments,
    required: ["id"],
    title: "Show snapshot",
  }),
];
