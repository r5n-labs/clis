import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { contractProblems, contractTemplate, hashContract, parseContract } from "../domain/contract";
import { cycleProblem, cycleThrough } from "../domain/dependencies";
import { yamlList } from "../domain/front-matter";
import { globProblem, matchesAny } from "../domain/glob";
import { slugify, uniqueId } from "../domain/ids";
import { nextAction } from "../domain/next";
import { availablePacks, resolvePack, stageInstruction } from "../domain/packs";
import {
  amend,
  approve,
  block,
  markReady,
  newRecord,
  addNote as noteOn,
  recordFailure,
  recordStageSuccess,
  resolve,
  start,
  withJournalStats,
} from "../domain/record";
import { utf8ByteLength } from "../domain/tokens";
import type {
  AriConfig,
  Contract,
  GateResult,
  JournalEvent,
  JournalEventType,
  NextAction,
  Pack,
  Stage,
  Task,
  TaskStatus,
} from "../domain/types";
import { currentStage, evaluateStage, scopedTestHashes } from "./gates";
import { changedFilesSince, fileHashes, headCommit, mergeBase, resolveCommit, treeHash } from "./repo";
import {
  appendJournal,
  CONTEXT_IDS_KEY,
  clearActive,
  contractFile,
  knowledgeIds,
  listProjectPacks,
  outsideAri,
  RECORD_GLOB,
  readActive,
  readConfig,
  readJournal,
  readTask,
  removeJournal,
  type StoredTask,
  stateDirectory,
  listTasks as storedTasks,
  type TaskListing,
  taskIds,
  writeActive,
  writeContract,
  writeKnowledgeEntry,
  writeRecord,
} from "./store";
import { claimsElsewhere } from "./worktrees";

export type Clock = () => string;
export type WorkflowOptions = { clock?: Clock };
export type CreateOptions = WorkflowOptions & { pack?: string; scope?: readonly string[] };
export type AmendOptions = WorkflowOptions & { onto?: string };
export type NoteOptions = WorkflowOptions & { task?: string };
export type TaskFilter = { statuses?: readonly TaskStatus[] };

export type CreatedTask = { id: string; contractPath: string; task: Task };
export type StageInstruction = { stage: string; instruction: string };
export type StartedTask = StageInstruction & { task: Task };
export type StageCheck = { task: Task; stage: string; gates: GateResult[]; ok: boolean; contractChanged: boolean };
export type CompletionOutcome = "advanced" | "done" | "failed" | "blocked";
export type StageCompletion = {
  outcome: CompletionOutcome;
  task: Task;
  stage: string;
  gates: GateResult[];
  next: StageInstruction | null;
  attempts: number;
  budget: number;
};
export type ResolvedTask = { task: Task; knowledgeId: string };
export type TaskView = { task: Task; stage: string | null; instruction: string | null; active: boolean };

type Workspace = { root: string; config: AriConfig; packs: Pack[]; projectPacks: Pack[]; state: string };
type OccupyingStatus = Extract<TaskStatus, "active" | "blocked">;

const TASK_ID_WORDS = 8;
const KNOWLEDGE_ID_WORDS = 6;
const ISO_DATE_LENGTH = 10;
const TEMPLATE_SCOPE_LINE = "\nscope: []\n";
const DECISION_FALLBACK_ID = "decision";
const DIRTY_PATHS_SHOWN = 10;
const OCCUPYING_HINTS: Record<OccupyingStatus, (id: string) => string> = {
  active: (id) => `Finish it with 'ari done', or block it with 'ari block ${id} --reason <text>'`,
  blocked: (id) => `A human answers it with 'ari resolve ${id} --answer <text>'`,
};

const systemClock: Clock = () => new Date().toISOString();

export async function createTask(root: string, title: string, options: CreateOptions = {}): Promise<CreatedTask> {
  const workspace = await openWorkspace(root);
  const name = title.trim();
  const slug = slugify(name, TASK_ID_WORDS);
  if (slug.length === 0) {
    throw new Exit(`The title "${title}" has no letters or digits to build a task id from`, 'Run ari new "<title>"');
  }
  const pack = resolvePack(options.pack ?? workspace.config.pack, workspace.projectPacks).name;
  const scope = [...(options.scope ?? [])];
  const invalid = scope.find((glob) => globProblem(glob) !== null);
  if (invalid !== undefined) {
    throw new Exit(`Scope glob ${JSON.stringify(invalid)} ${globProblem(invalid)}`, "Pass globs relative to the root");
  }
  const id = uniqueId(slug, taskIds(root));
  const text = withScope(contractTemplate(name, pack), scope);
  const record = newRecord(id, clockOf(options)());
  writeRecord(root, record);
  writeContract(root, id, text);
  return { contractPath: contractFile(id), id, task: { contract: parseContract(id, text, workspace.config), record } };
}

export async function readyTask(root: string, id: string, options: WorkflowOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const { task } = readTask(root, id, workspace.config);
  const record = markReady(task.record, clockOf(options)());
  const problems = [
    ...contractProblems(task.contract, workspace.packs),
    ...unknownDependencies(task.contract, root),
    ...cycleProblems(workspace, task.contract),
  ];
  requireNoProblems(id, problems, `Fix ${contractFile(id)}, then run 'ari ready ${id}'`);
  writeRecord(root, record);
  return { contract: task.contract, record };
}

export async function startTask(root: string, id: string, options: WorkflowOptions = {}): Promise<StartedTask> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = readTask(root, id, workspace.config);
  const { contract } = task;
  const at = clockOf(options)();
  requireFreeWorktree(workspace, id);
  await requireUnclaimed(workspace, id);
  if (isOccupying(task.record.status)) return adoptTask(workspace, task, at);
  const base = await headCommit(root);
  const lockHashes = await fileHashes(root, contract.lock);
  const testHashes = await scopedTestHashes(root, workspace.config, contract);
  const record = start(task.record, base, hashContract(contractText), lockHashes, testHashes, at);
  requireNoProblems(id, contractProblems(contract, workspace.packs), `Fix ${contractFile(id)}, then start it again`);
  requireDependenciesDone(workspace, contract);
  await requireCleanTree(root, id);
  requireLockCoverage(contract, lockHashes);
  writeRecord(root, record);
  writeActive(workspace.state, { since: at, task: id });
  const started = { contract, record };
  return { ...instructionFor(started, packOf(workspace, contract)), task: started };
}

export async function checkActive(root: string, options: WorkflowOptions = {}): Promise<StageCheck> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = requireActiveTask(workspace);
  const pack = packOf(workspace, task.contract);
  const stage = currentStage(task, pack);
  const gates = await evaluateStage({ config: workspace.config, pack, root, task });
  const ok = gates.every((gate) => gate.ok);
  appendJournal(workspace.state, gateEvent("check", task, stage, gates, clockOf(options)()));
  const contractChanged = hashContract(contractText) !== task.record.contractHash;
  return { contractChanged, gates, ok, stage: stage.name, task };
}

export async function completeStage(root: string, options: WorkflowOptions = {}): Promise<StageCompletion> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = requireActiveTask(workspace);
  const { contract } = task;
  if (hashContract(contractText) !== task.record.contractHash) {
    throw new Exit(
      `The contract of "${contract.id}" changed after it was frozen`,
      `Run 'ari amend ${contract.id} --reason <text>' to accept the change`,
    );
  }
  const pack = packOf(workspace, contract);
  const stage = currentStage(task, pack);
  const tree = await treeHash(root, [RECORD_GLOB]);
  const gates = await evaluateStage({ config: workspace.config, pack, root, task });
  const at = clockOf(options)();
  appendJournal(workspace.state, gateEvent("done", task, stage, gates, at));
  const budget = contract.budget.attempts;
  const summary = { budget, gates, stage: stage.name };
  const journal = readJournal(workspace.state, contract.id);
  const current = { ...task.record, knowledgeUsed: usedKnowledge(task.record.knowledgeUsed, journal) };

  if (!gates.every((gate) => gate.ok)) {
    const record = recordFailure(current, { at, gates, stage: stage.name, treeHash: tree }, budget);
    writeRecord(root, record);
    const outcome = record.status === "blocked" ? "blocked" : "failed";
    return { ...summary, attempts: record.attempts, next: null, outcome, task: { contract, record } };
  }

  const testHashes = await scopedTestHashes(root, workspace.config, contract);
  const evidence = { at, gates, stage: stage.name, testHashes, treeHash: tree };
  const passed = recordStageSuccess(current, evidence, pack.stages.length, testHashes);
  const finished = passed.status === "done";
  const record = finished ? withJournalStats(passed, journal) : passed;
  writeRecord(root, record);
  const advanced = { contract, record };
  if (finished) {
    clearActive(workspace.state);
    removeJournal(workspace.state, contract.id);
    return { ...summary, attempts: record.attempts, next: null, outcome: "done", task: advanced };
  }
  const following = instructionFor(advanced, pack);
  return { ...summary, attempts: record.attempts, next: following, outcome: "advanced", task: advanced };
}

export async function amendTask(root: string, id: string, reason: string, options: AmendOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = readTask(root, id, workspace.config);
  const { contract, record } = task;
  const started = isOccupying(record.status);
  if (options.onto !== undefined && !started) {
    throw new Exit(
      `Task "${id}" is ${record.status}; only an active or blocked task has a base to move`,
      `Run 'ari amend ${id} --reason <text>' without --onto`,
    );
  }
  const lockHashes = await fileHashes(root, contract.lock);
  const reviewed = record.status !== "draft" && record.status !== "done";
  if (reviewed) {
    const problems = [...contractProblems(contract, workspace.packs), ...cycleProblems(workspace, contract)];
    requireNoProblems(id, problems, `Fix ${contractFile(id)}, then run 'ari amend ${id}' again`);
  }
  const stage = reviewed ? currentStage(task, packOf(workspace, contract)).name : null;
  if (started) requireLockCoverage(contract, lockHashes);
  const stageTestHashes = started
    ? await scopedTestHashes(root, workspace.config, contract)
    : { ...record.stageTestHashes };
  const base =
    options.onto === undefined ? null : await mergeBase(root, "HEAD", await resolveCommit(root, options.onto));
  const amendment = { base, contractHash: hashContract(contractText), lockHashes, reason, stage, stageTestHashes };
  const amended = { contract, record: amend(record, amendment, clockOf(options)()) };
  writeRecord(root, amended.record);
  return amended;
}

export async function blockTask(
  root: string,
  id: string,
  reason: string,
  options: WorkflowOptions = {},
): Promise<Task> {
  const workspace = await openWorkspace(root);
  const { task } = readTask(root, id, workspace.config);
  const record = block(task.record, reason, clockOf(options)());
  writeRecord(root, record);
  return { contract: task.contract, record };
}

export async function resolveTask(
  root: string,
  id: string,
  answer: string,
  options: WorkflowOptions = {},
): Promise<ResolvedTask> {
  const workspace = await openWorkspace(root);
  const { task } = readTask(root, id, workspace.config);
  const at = clockOf(options)();
  const record = resolve(task.record, answer, at);
  const text = answer.trim();
  const limit = workspace.config.knowledge.maxEntryBytes;
  const size = utf8ByteLength(text);
  if (size > limit) {
    throw new Exit(
      `The answer is ${size} bytes, but a knowledge entry holds at most ${limit}`,
      "Shorten the answer, or raise knowledge.maxEntryBytes in .ari/config.json",
    );
  }
  const slug = slugify(text, KNOWLEDGE_ID_WORDS);
  const knowledgeId = uniqueId(slug.length > 0 ? slug : DECISION_FALLBACK_ID, knowledgeIds(root));
  writeKnowledgeEntry(root, {
    created: at.slice(0, ISO_DATE_LENGTH),
    id: knowledgeId,
    kind: "decision",
    scope: [...task.contract.scope],
    sources: [id],
    status: "active",
    supersededBy: null,
    supersedes: [],
    text,
  });
  writeRecord(root, record);
  return { knowledgeId, task: { contract: task.contract, record } };
}

export async function approveStage(root: string, id: string, by: string, options: WorkflowOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const { task } = readTask(root, id, workspace.config);
  const stage = currentStage(task, packOf(workspace, task.contract));
  const record = approve(task.record, stage.name, by, clockOf(options)());
  writeRecord(root, record);
  return { contract: task.contract, record };
}

export async function addNote(root: string, text: string, options: NoteOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const id = options.task ?? requireActivePointer(workspace);
  const { task } = readTask(root, id, workspace.config);
  const record = noteOn(task.record, text, clockOf(options)());
  writeRecord(root, record);
  return { contract: task.contract, record };
}

export async function next(root: string): Promise<NextAction> {
  const workspace = await openWorkspace(root);
  const active = readActive(workspace.state);
  const own = active === null ? null : pointedTask(workspace, active.task);
  if (own !== null && isOccupying(own.record.status)) {
    return nextAction({ active, claimed: new Set(), invalid: [], packs: workspace.packs, tasks: [own] });
  }
  const { invalid, tasks } = storedTasks(root, workspace.config);
  const claimed = new Set((await claimsElsewhere(root)).keys());
  return nextAction({ active, claimed, invalid, packs: workspace.packs, tasks });
}

export async function listTasks(root: string, filter: TaskFilter = {}): Promise<TaskListing> {
  const workspace = await openWorkspace(root);
  const listing = storedTasks(root, workspace.config);
  const { statuses } = filter;
  if (statuses === undefined) return listing;
  return { invalid: listing.invalid, tasks: listing.tasks.filter((task) => statuses.includes(task.record.status)) };
}

export async function showTask(root: string, id: string): Promise<TaskView> {
  const workspace = await openWorkspace(root);
  const { task } = readTask(root, id, workspace.config);
  const started = task.record.status === "active" || task.record.status === "blocked";
  const stage = started ? instructionFor(task, packOf(workspace, task.contract)) : null;
  const active = readActive(workspace.state)?.task === id;
  return { active, instruction: stage?.instruction ?? null, stage: stage?.stage ?? null, task };
}

async function openWorkspace(root: string): Promise<Workspace> {
  const config = readConfig(root);
  const projectPacks = listProjectPacks(root);
  return { config, packs: availablePacks(projectPacks), projectPacks, root, state: await stateDirectory(root) };
}

function clockOf(options: WorkflowOptions): Clock {
  return options.clock ?? systemClock;
}

function packOf(workspace: Workspace, contract: Contract): Pack {
  return resolvePack(contract.pack, workspace.projectPacks);
}

function instructionFor(task: Task, pack: Pack): StageInstruction {
  const stage = currentStage(task, pack);
  return { instruction: stageInstruction(stage, task.contract.id), stage: stage.name };
}

function withScope(template: string, scope: readonly string[]): string {
  if (scope.length === 0) return template;
  if (!template.includes(TEMPLATE_SCOPE_LINE)) throw new Error("The contract template has no empty scope line");
  return template.replace(TEMPLATE_SCOPE_LINE, `\nscope: ${yamlList(scope)}\n`);
}

function requireNoProblems(id: string, problems: readonly string[], hint: string): void {
  if (problems.length === 0) return;
  const list = problems.map((problem) => `  - ${problem}`).join("\n");
  throw new Exit(`The contract of "${id}" has ${problems.length} problem(s):\n${list}`, hint);
}

function isOccupying(status: TaskStatus): status is OccupyingStatus {
  return status === "active" || status === "blocked";
}

function pointedTask(workspace: Workspace, id: string): Task | null {
  return taskIds(workspace.root).includes(id) ? readTask(workspace.root, id, workspace.config).task : null;
}

function adoptTask(workspace: Workspace, task: Task, at: string): StartedTask {
  const id = task.contract.id;
  if (readActive(workspace.state)?.task !== id) writeActive(workspace.state, { since: at, task: id });
  return { ...instructionFor(task, packOf(workspace, task.contract)), task };
}

async function requireUnclaimed(workspace: Workspace, id: string): Promise<void> {
  const holder = (await claimsElsewhere(workspace.root)).get(id);
  if (holder === undefined) return;
  throw new Exit(
    `Task "${id}" is already held by the worktree at ${holder}`,
    "Continue it there, or run 'ari next' here for other work",
  );
}

async function requireCleanTree(root: string, id: string): Promise<void> {
  const dirty = outsideAri(await changedFilesSince(root, "HEAD"));
  if (dirty.length === 0) return;
  const hidden = dirty.length - DIRTY_PATHS_SHOWN;
  const more = hidden > 0 ? ` and ${hidden} more` : "";
  throw new Exit(
    `Task "${id}" cannot start with uncommitted changes outside .ari: ${dirty.slice(0, DIRTY_PATHS_SHOWN).join(", ")}${more}`,
    `Commit, stash or ignore them, then run 'ari start ${id}'; the scope gate counts every change since the start commit`,
  );
}

function requireLockCoverage(contract: Contract, lockHashes: Record<string, string>): void {
  const paths = Object.keys(lockHashes);
  const uncovered = contract.lock.find((glob) => !paths.some((path) => matchesAny(path, [glob])));
  if (uncovered === undefined) return;
  throw new Exit(
    `Lock glob ${JSON.stringify(uncovered)} of task "${contract.id}" matches no file that git tracks or would track`,
    `Fix the lock list in ${contractFile(contract.id)}: escape [ ] { } * ? with a backslash, and lock only files that are not ignored`,
  );
}

function cycleProblems(workspace: Workspace, contract: Contract): string[] {
  const { tasks } = storedTasks(workspace.root, workspace.config);
  const depends = new Map(tasks.map((task) => [task.contract.id, task.contract.depends]));
  depends.set(
    contract.id,
    contract.depends.filter((dependency) => dependency !== contract.id),
  );
  const cycle = cycleThrough(contract.id, (id) => depends.get(id) ?? []);
  return cycle === null ? [] : [cycleProblem(cycle)];
}

function unknownDependencies(contract: Contract, root: string): string[] {
  const ids = new Set(taskIds(root));
  return contract.depends
    .filter((dependency) => dependency.trim().length > 0 && dependency !== contract.id && !ids.has(dependency))
    .map((dependency) => `depends names the unknown task "${dependency}"`);
}

function requireDependenciesDone(workspace: Workspace, contract: Contract): void {
  const ids = new Set(taskIds(workspace.root));
  const pending = contract.depends.filter(
    (dependency) =>
      !ids.has(dependency) || readTask(workspace.root, dependency, workspace.config).task.record.status !== "done",
  );
  if (pending.length === 0) return;
  const cycles = cycleProblems(workspace, contract).map((problem) => `; ${problem}`);
  throw new Exit(
    `Task "${contract.id}" depends on unfinished tasks: ${pending.join(", ")}${cycles.join("")}`,
    "Finish those tasks first; 'ari next' shows the order",
  );
}

function requireFreeWorktree(workspace: Workspace, id: string): void {
  const pointer = readActive(workspace.state);
  if (pointer === null || pointer.task === id || !taskIds(workspace.root).includes(pointer.task)) return;
  const { status } = readTask(workspace.root, pointer.task, workspace.config).task.record;
  if (status !== "active" && status !== "blocked") return;
  throw new Exit(
    `Task "${pointer.task}" is already ${status} in this worktree; one task runs per worktree`,
    OCCUPYING_HINTS[status](pointer.task),
  );
}

function requireActivePointer(workspace: Workspace): string {
  const pointer = readActive(workspace.state);
  if (pointer !== null) return pointer.task;
  throw new Exit("No task is active in this worktree", "Run 'ari next' to see what to do");
}

function requireActiveTask(workspace: Workspace): StoredTask {
  const id = requireActivePointer(workspace);
  const stored = readTask(workspace.root, id, workspace.config);
  const { question, status } = stored.task.record;
  if (status === "active") return stored;
  if (status === "blocked") {
    throw new Exit(`Task "${id}" is blocked: ${question ?? "no question was recorded"}`, OCCUPYING_HINTS.blocked(id));
  }
  throw new Exit(`Task "${id}" is ${status}, not active`, "Run 'ari next' to see what to do");
}

function usedKnowledge(existing: readonly string[], journal: readonly JournalEvent[]): string[] {
  const used = journal.flatMap((event) => {
    const ids = event.detail[CONTEXT_IDS_KEY];
    return event.type === "context" && Array.isArray(ids) ? ids : [];
  });
  return [...new Set([...existing, ...used])].sort(compareStrings);
}

function gateEvent(
  type: JournalEventType,
  task: Task,
  stage: Stage,
  gates: readonly GateResult[],
  at: string,
): JournalEvent {
  const failing = gates.filter((gate) => !gate.ok).map((gate) => gate.gate);
  return { at, detail: { failing, ok: failing.length === 0, stage: stage.name }, task: task.contract.id, type };
}
