import { rmSync } from "node:fs";
import { canPrompt, Exit, errorMessage, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { acceptCommand, answerCommand, blockCommand, startCommand } from "../domain/commands";
import { compareStrings } from "../domain/compare";
import {
  amendableProblems,
  contractProblems,
  contractTemplate,
  hashContract,
  parseContract,
  type TemplateExtras,
} from "../domain/contract";
import { cycleProblem, cycleThrough } from "../domain/dependencies";
import { yamlList } from "../domain/front-matter";
import { matchesAny, shownGlob, writtenFileGlobProblem, writtenGlobProblem } from "../domain/glob";
import { slugify, uniqueId } from "../domain/ids";
import { stableStringify } from "../domain/json";
import { type InvalidTask, nextAction } from "../domain/next";
import {
  classifyStage,
  escalationOf,
  REVIEWER_ASKS,
  RUN_BLOCK_AUTHOR,
  RUN_NOTE_AUTHOR,
  type StageClass,
} from "../domain/outcomes";
import { availablePacks, gatesHash, resolvePack, stageInstruction } from "../domain/packs";
import { hasAnyLabel } from "../domain/priority";
import {
  amend,
  approve,
  block,
  blockedByRun,
  committedText,
  markReady,
  newRecord,
  addNote as noteOn,
  recordFailure,
  recordStageSuccess,
  recordWaiting,
  resolve,
  start,
  withJournalStats,
} from "../domain/record";
import { utf8ByteLength } from "../domain/tokens";
import type {
  ActivePointer,
  AriConfig,
  Contract,
  GateKind,
  GateResult,
  JournalEvent,
  JournalEventType,
  NextAction,
  Pack,
  Stage,
  Task,
  TaskRecord,
  TaskStatus,
} from "../domain/types";
import { designArtifacts, strayAriPaths } from "./ari-paths";
import { type Clock, systemClock } from "./clock";
import { requireSignedDecisions } from "./decisions/local-check";
import { type DecisionSigner, sealDecision, signedDecision } from "./decisions/recording";
import { type ScaffoldedDesign, scaffoldDesigns } from "./design-scaffold";
import { FOLLOW_UP, requireDoneChange } from "./done-amendment";
import { currentStage, evaluateStage, reviewedState, scopedTestHashes } from "./gates";
import { journalBatches } from "./journal";
import { createEntry, dateOf } from "./knowledge";
import {
  type Committable,
  committedRedaction,
  LOCAL_COPIES_HINT,
  LOCAL_COPY_REFUSED,
  localCopyMessages,
  PRIVATE_DATA_REFUSED,
  PRIVATE_HINT,
  privateDataProblems,
  readLocalTier,
  requireCommittable,
  withCommittable,
  withheldText,
} from "./privacy-guard";
import { withLock, withLockWhile } from "./record-lock";
import {
  changedFilesBetween,
  changedFilesSince,
  fileHashes,
  headCommit,
  hiddenFiles,
  mergeBase,
  resolveCommit,
  treeHash,
} from "./repo";
import type { Ledger } from "./run-ledger/ledger";
import {
  appendJournal,
  claimLockPath,
  clearActive,
  contextIds,
  contractFile,
  createTaskFiles,
  knowledgePath,
  listProjectPacks,
  outsideAri,
  RECORD_GLOB,
  readActive,
  readConfig,
  readTask,
  removeJournal,
  type StoredTask,
  stateDirectory,
  listTasks as storedTasks,
  type TaskListing,
  takenTaskIds,
  taskIds,
  updateRecord,
  writeActive,
} from "./store";
import { requireTrustedConfig } from "./trust/guard";
import { claimsElsewhere, doneOnBranch, TASK_HELD_ELSEWHERE } from "./worktrees";

export type WorkflowOptions = { clock?: Clock; ledger?: Ledger | null };
export type CompletionOptions = WorkflowOptions & { task?: string; successOnly?: boolean };
export type CreateOptions = WorkflowOptions & TemplateExtras & { pack?: string; scope?: readonly string[] };
export type DecisionOptions = WorkflowOptions & { signer?: DecisionSigner | null };
export type AmendOptions = DecisionOptions & { onto?: string };
export type NoteOptions = WorkflowOptions & { task?: string; byRun?: boolean };
export type BlockOptions = WorkflowOptions & { byRun?: boolean };
export type TaskFilter = { statuses?: readonly TaskStatus[]; labels?: readonly string[] };

export type CreatedTask = { id: string; contractPath: string; task: Task; designs: ScaffoldedDesign[] };
export type StageInstruction = { stage: string; instruction: string };
export type StartedTask = StageInstruction & { task: Task };
export type StageCheck = {
  task: Task;
  stage: string;
  gates: GateResult[];
  ok: boolean;
  contractChanged: boolean;
  gatesChanged: boolean;
};
export type CompletionOutcome = "advanced" | "done" | "failed" | "blocked" | "waiting" | "unavailable";
export type StageCompletion = {
  outcome: CompletionOutcome;
  task: Task;
  stage: string;
  gates: GateResult[];
  next: StageInstruction | null;
  attempts: number;
  budget: number;
  recorded: boolean;
  warnings: string[];
};
export type ResolvedTask = { task: Task; knowledgeId: string | null };
export type BlockedTask = Task & { withheld: string[] };
export type TaskView = { task: Task; stage: string | null; instruction: string | null; active: boolean };

type Workspace = { root: string; config: AriConfig; packs: Pack[]; projectPacks: Pack[]; state: string };
type OccupyingStatus = Extract<TaskStatus, "active" | "blocked">;
type ContractProblem = string | { private: string } | { local: string };

export const FROZEN_GATES_CHANGED = "FrozenGatesChanged";
export const TASK_DONE_ON_BRANCH = "TaskDoneOnBranch";
export const POINTER_NOT_RESTORED = "PointerNotRestored";
export const TREE_CHANGED_DURING_GATES = "TreeChangedDuringGates";
export const UNWRITABLE_SCOPE = "UnwritableScope";

const TASK_ID_WORDS = 8;
const SUCCESS_ONLY_CLASSES: readonly StageClass[] = ["passed", "waiting", "escalated"];
const TEMPLATE_SCOPE_LINE = "\nscope: []\n";
const DIRTY_PATHS_SHOWN = 10;
const CLAIM_SUBJECT = "the tasks that worktrees hold";
const UNJUDGED_PATHS = [".ari/knowledge/**"];
const NEVER = (): boolean => false;
const STARTS_CONFIGURED_COMMANDS: Record<GateKind, (config: AriConfig) => boolean> = {
  approval: NEVER,
  artifact: NEVER,
  checks: NEVER,
  command: () => true,
  criteria: NEVER,
  invariants: NEVER,
  locked: NEVER,
  regression: (config) => config.regression.setup.length > 0,
  review: (config) => config.review.agent !== undefined || config.review.command !== null,
  scope: NEVER,
  "tests-unchanged": NEVER,
};
const OCCUPYING_HINTS: Record<OccupyingStatus, (id: string) => string> = {
  active: (id) => `Finish it with 'ari done', or block it with '${blockCommand(id)}'`,
  blocked: (id) => `A person answers it with '${answerCommand(id)}'`,
};

export async function createTask(root: string, title: string, options: CreateOptions = {}): Promise<CreatedTask> {
  const workspace = await openWorkspace(root);
  const name = title.trim();
  const slug = slugify(name, TASK_ID_WORDS);
  if (slug.length === 0) {
    throw new Exit(
      `The title "${title}" has no letters or digits to build a task id from`,
      'Run ari task --new "<title>"',
    );
  }
  const pack = resolvePack(options.pack ?? workspace.config.pack, workspace.projectPacks);
  const scope = [...(options.scope ?? [])];
  const invalid = scope.find((glob) => writtenFileGlobProblem(glob) !== null);
  if (invalid !== undefined) {
    throw new Exit(
      `Scope glob ${shownGlob(invalid)} ${writtenFileGlobProblem(invalid)}`,
      "Pass globs relative to the root",
    );
  }
  await requireCommittable(root, [
    { text: name, where: "The title" },
    ...(options.labels ?? []).map((label) => ({ text: label, where: "The label" })),
    ...scope.map((glob) => ({ text: glob, where: "The scope" })),
  ]);
  const id = uniqueId(slug, takenTaskIds(root));
  const extras = { labels: options.labels, priority: options.priority };
  const text = withScope(contractTemplate(name, pack.name, extras), scope);
  const record = newRecord(id, clockOf(options)());
  createTaskFiles(root, workspace.state, record, text);
  const designs = scaffoldDesigns(root, pack, id, name);
  const task = { contract: parseContract(id, text, workspace.config), record };
  return { contractPath: contractFile(id), designs, id, task };
}

export async function readyTask(root: string, id: string, options: WorkflowOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = readTask(root, id, workspace.config);
  const at = clockOf(options)();
  markReady(task.record, at);
  const problems = [
    ...contractProblems(task.contract, workspace.packs),
    ...unknownDependencies(task.contract, root),
    ...cycleProblems(workspace, task.contract),
    ...(await contractCopies(root, contractText)),
  ];
  requireNoProblems(id, problems, `Fix ${contractFile(id)}, then run 'ari task ${id} --ready'`);
  const record = updateRecord(root, workspace.state, id, (fresh) => markReady(fresh, at));
  return { contract: task.contract, record };
}

export async function startTask(root: string, id: string, options: WorkflowOptions = {}): Promise<StartedTask> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = readTask(root, id, workspace.config);
  const { contract } = task;
  const at = clockOf(options)();
  await requireClaimable(workspace, id);
  if (isOccupying(task.record.status)) return claimed(workspace, id, () => adoptTask(workspace, task, at));
  const base = await headCommit(root);
  const lockHashes = await fileHashes(root, contract.lock);
  const testHashes = await scopedTestHashes(root, workspace.config, contract);
  const frozen = {
    contractHash: hashContract(contractText),
    gatesHash: currentGatesHash(workspace, contract),
    lockHashes,
    stageTestHashes: testHashes,
  };
  const begin = (record: TaskRecord): TaskRecord => start(record, base, frozen, at);
  begin(task.record);
  const problems = [...contractProblems(contract, workspace.packs), ...(await contractCopies(root, contractText))];
  requireNoProblems(id, problems, `Fix ${contractFile(id)}, then start it again`);
  requireDependenciesDone(workspace, contract);
  await requireCleanTree(root, id, designArtifacts(packOf(workspace, contract), id));
  requireLockCoverage(contract, lockHashes);
  return claimed(workspace, id, () => {
    const pointer = { since: at, task: id };
    const record = recordUnderPointer(workspace.state, pointer, () => updateRecord(root, workspace.state, id, begin));
    const started = { contract, record };
    return { ...instructionFor(started, packOf(workspace, contract)), task: started };
  });
}

export async function checkActive(root: string, options: WorkflowOptions = {}): Promise<StageCheck> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = requireActiveTask(workspace);
  const pack = packOf(workspace, task.contract);
  const stage = currentStage(task, pack);
  const tree = await treeHash(root, [RECORD_GLOB]);
  const gates = await evaluateStage({ config: workspace.config, ledger: options.ledger ?? null, pack, root, task });
  const ok = gates.every((gate) => gate.ok);
  const outcome = classifyStage(gates);
  appendJournal(workspace.state, gateEvent("check", task, stage, gates, clockOf(options)(), { outcome, tree }));
  const contractChanged = hashContract(contractText) !== task.record.contractHash;
  const gatesChanged = currentGatesHash(workspace, task.contract) !== task.record.gatesHash;
  return { contractChanged, gates, gatesChanged, ok, stage: stage.name, task };
}

export async function frozenInputsChanged(root: string, id: string): Promise<boolean> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = readTask(root, id, workspace.config);
  if (task.record.status !== "active") return false;
  const contractChanged = hashContract(contractText) !== task.record.contractHash;
  return contractChanged || currentGatesHash(workspace, task.contract) !== task.record.gatesHash;
}

export async function completeStage(root: string, options: CompletionOptions = {}): Promise<StageCompletion> {
  const workspace = await openWorkspace(root);
  const stored = requireActiveTask(workspace, options.task);
  const { task } = stored;
  const { contract } = task;
  requireFrozenGates(workspace, stored);
  await requireSignedDecisions({ config: workspace.config, record: task.record, root });
  const pack = packOf(workspace, contract);
  const stage = currentStage(task, pack);
  const clock = clockOf(options);
  const started = clock();
  await settleTrustFirst(workspace, stage);
  const tree = await treeHash(root, [RECORD_GLOB]);
  const gates = await evaluateStage({ config: workspace.config, ledger: options.ledger ?? null, pack, root, task });
  const redact = await committedRedaction(root, task.record.base ?? undefined);
  const recorded = committedText(gates, redact);
  const at = clock();
  const outcome = classifyStage(gates);
  if (outcome === "passed") await requireUnchangedJudgedTree(root, contract.id, tree);
  appendJournal(workspace.state, gateEvent("done", task, stage, gates, at, { outcome, tree }));
  const budget = contract.budget.attempts;
  const summary = { budget, gates, stage: stage.name };
  const journal = [...journalBatches(workspace.state, contract.id)].flat();
  const settle = (change: (record: TaskRecord) => TaskRecord): TaskRecord =>
    updateRecord(root, workspace.state, contract.id, (fresh) => {
      requireUnchangedGateInputs(task.record, fresh);
      return change({ ...fresh, knowledgeUsed: usedKnowledge(fresh.knowledgeUsed, journal) });
    });
  const settled = (record: TaskRecord, result: CompletionOutcome): StageCompletion => ({
    ...summary,
    attempts: record.attempts,
    next: null,
    outcome: result,
    recorded: true,
    task: { contract, record },
    warnings: [],
  });
  const unrecorded = { ...summary, attempts: task.record.attempts, next: null, recorded: false, task, warnings: [] };

  if (options.successOnly === true && !SUCCESS_ONLY_CLASSES.includes(outcome)) {
    return { ...unrecorded, outcome: outcome === "unavailable" ? "unavailable" : "failed" };
  }
  switch (outcome) {
    case "unavailable":
      return { ...unrecorded, outcome: "unavailable" };
    case "failed": {
      const record = settle((current) =>
        recordFailure(current, { at, gates: recorded, stage: stage.name, treeHash: tree }, budget),
      );
      return settled(record, record.status === "blocked" ? "blocked" : "failed");
    }
    case "escalated": {
      const escalation = escalationOf(gates);
      const question = redact(`${REVIEWER_ASKS}${escalation?.question ?? ""}`);
      return settled(
        settle((current) => block(current, question, at, escalation?.by ?? null)),
        "blocked",
      );
    }
    case "waiting": {
      const waiting = { at: started, gates: recorded, stage: stage.name, treeHash: tree };
      return settled(
        settle((current) => recordWaiting(current, waiting)),
        "waiting",
      );
    }
    case "passed":
      break;
  }

  const testHashes = await scopedTestHashes(root, workspace.config, contract);
  const evidence = { at, gates: recorded, stage: stage.name, testHashes, treeHash: tree };
  const record = settle((current) => {
    const passed = recordStageSuccess(current, evidence, pack.stages.length, testHashes);
    return passed.status === "done" ? withJournalStats(passed, journal) : passed;
  });
  const finished = record.status === "done";
  const advanced = { contract, record };
  if (finished) {
    removeJournal(workspace.state, contract.id);
    const released = await releaseWorktree(workspace, contract.id);
    return { ...settled(record, "done"), warnings: released === null ? [] : [released] };
  }
  return { ...settled(record, "advanced"), next: instructionFor(advanced, pack) };
}

export async function amendTask(root: string, id: string, reason: string, options: AmendOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const { contractText, task } = readTask(root, id, workspace.config);
  const { contract, record } = task;
  const started = isOccupying(record.status);
  const done = record.status === "done";
  const exemptAt = record.base ?? undefined;
  await requireCommittable(root, [{ text: reason, where: "The reason" }], exemptAt);
  if (options.onto !== undefined && !started) {
    const without = `Run '${acceptCommand(id)}' without --onto`;
    throw new Exit(
      `Task "${id}" is ${record.status}; only an active or blocked task has a base to move`,
      done ? `${without}, or ${FOLLOW_UP}` : without,
    );
  }
  if (done) await requireDoneChange(root, workspace.config, task, contractText);
  const lockHashes = done ? { ...record.lockHashes } : await fileHashes(root, contract.lock);
  const reviewed = record.status !== "draft" && !done;
  const copies = await contractCopies(root, contractText, exemptAt);
  const checked = done ? amendableProblems(contract, workspace.packs) : [];
  const problems = reviewed
    ? [...contractProblems(contract, workspace.packs), ...cycleProblems(workspace, contract), ...copies]
    : [...checked, ...copies];
  const fix = `Fix ${contractFile(id)}, then run '${acceptCommand(id)}' again`;
  requireNoProblems(id, problems, done ? `${fix}, or ${FOLLOW_UP}` : fix);
  if (started) requireStageContinuity(task, packOf(workspace, contract));
  const stage = reviewed ? currentStage(task, packOf(workspace, contract)).name : null;
  if (started) requireLockCoverage(contract, lockHashes);
  const stageTestHashes = started
    ? await scopedTestHashes(root, workspace.config, contract)
    : { ...record.stageTestHashes };
  const base =
    options.onto === undefined ? null : await mergeBase(root, "HEAD", await resolveCommit(root, options.onto));
  const amendment = {
    base,
    contractHash: hashContract(contractText),
    gatesHash: done ? record.gatesHash : currentGatesHash(workspace, contract),
    lockHashes,
    reason,
    stage,
    stageTestHashes,
  };
  const at = clockOf(options)();
  const apply = (current: TaskRecord): TaskRecord => amend(current, amendment, at);
  const signing = { apply, config: workspace.config, kind: "contract" as const, record, root };
  const signed = await signedDecision({ ...signing, signer: options.signer });
  const amended = updateRecord(root, workspace.state, id, (fresh) => sealDecision(fresh, signed, signing));
  return { contract, record: amended };
}

export async function blockTask(
  root: string,
  id: string,
  reason: string,
  options: BlockOptions = {},
): Promise<BlockedTask> {
  const workspace = await openWorkspace(root);
  const { task } = readTask(root, id, workspace.config);
  const at = clockOf(options)();
  const by = options.byRun === true ? RUN_BLOCK_AUTHOR : null;
  block(task.record, reason, at, by);
  const tier = await readLocalTier(root, task.record.base ?? undefined);
  const { text, withheld } = withheldText(reason, tier);
  const record = updateRecord(root, workspace.state, id, (fresh) => block(fresh, text, at, by));
  return { contract: task.contract, record, withheld };
}

export async function resolveTask(
  root: string,
  id: string,
  answer: string,
  options: DecisionOptions = {},
): Promise<ResolvedTask> {
  const workspace = await openWorkspace(root);
  const { task } = readTask(root, id, workspace.config);
  const at = clockOf(options)();
  resolve(task.record, answer, at);
  const byRun = blockedByRun(task.record);
  if (!byRun) requireWritableScope(id, task.contract.scope);
  const text = answer.trim();
  const answered: Committable[] = [{ text, where: "The answer" }];
  const exemptAt = task.record.base ?? undefined;
  await requireCommittable(root, answered, exemptAt);
  const limit = workspace.config.knowledge.maxEntryBytes;
  if (!byRun) requireEntryRoom(text, limit);
  const draft = { kind: "decision" as const, scope: task.contract.scope, text };
  const origin = { created: dateOf(at), sources: [id], supersedes: [] };
  const created: { id: string | null } = { id: null };
  const guard = await withCommittable(root, answered, exemptAt);
  const apply = (record: TaskRecord): TaskRecord => resolve(record, answer, at);
  const signing = { apply, config: workspace.config, kind: "answer" as const, record: task.record, root };
  const signed = await signedDecision({ ...signing, signer: options.signer });
  try {
    const record = updateRecord(root, workspace.state, id, (fresh) => {
      const resolved = sealDecision(fresh, signed, signing);
      if (blockedByRun(fresh)) return guard(() => resolved);
      requireWritableScope(id, draft.scope);
      requireEntryRoom(text, limit);
      created.id = createEntry(root, workspace.state, draft, origin, { budget: null, guard }).id;
      return resolved;
    });
    return { knowledgeId: created.id, task: { contract: task.contract, record } };
  } catch (error) {
    if (created.id !== null) rmSync(knowledgePath(root, created.id), { force: true });
    throw error;
  }
}

function requireEntryRoom(text: string, limit: number): void {
  const size = utf8ByteLength(text);
  if (size <= limit) return;
  throw new Exit(
    `The answer is ${size} bytes, but a knowledge entry holds at most ${limit}`,
    "Shorten the answer, or raise knowledge.maxEntryBytes in .ari/config.json",
  );
}

function requireWritableScope(id: string, scope: readonly string[]): void {
  const unwritable = scope.find((glob) => writtenGlobProblem(glob) !== null);
  if (unwritable === undefined) return;
  throw new Exit(
    `The answer becomes a decision entry with the scope of task "${id}", whose glob ${shownGlob(unwritable)} ${writtenGlobProblem(unwritable)}`,
    `Fix the glob in ${contractFile(id)}, run '${acceptCommand(id)}', then answer again`,
    FAILURE_EXIT_CODE,
    { tag: UNWRITABLE_SCOPE },
  );
}

export async function approveStage(root: string, id: string, by: string, options: DecisionOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const stored = readTask(root, id, workspace.config);
  const { contract, record: current } = stored.task;
  const pack = packOf(workspace, contract);
  if (current.status === "active") requireFrozenGates(workspace, stored);
  const stage = currentStage(stored.task, pack);
  const reviewed = await reviewedState(root, stage, id);
  const at = clockOf(options)();
  const apply = (record: TaskRecord): TaskRecord => approve(record, { ...reviewed, by, stage: stage.name }, at);
  const signing = { apply, config: workspace.config, kind: "stage" as const, record: current, root };
  const signed = await signedDecision({ ...signing, signer: options.signer });
  const record = updateRecord(root, workspace.state, id, (fresh) => {
    requireSameStage(current, fresh);
    return sealDecision(fresh, signed, signing);
  });
  return { contract, record };
}

export async function addNote(root: string, text: string, options: NoteOptions = {}): Promise<Task> {
  const workspace = await openWorkspace(root);
  const id = options.task ?? requireActivePointer(workspace);
  const { task } = readTask(root, id, workspace.config);
  const at = clockOf(options)();
  const by = options.byRun === true ? RUN_NOTE_AUTHOR : null;
  const record = updateRecord(root, workspace.state, id, (fresh) => noteOn(fresh, text, at, by));
  return { contract: task.contract, record };
}

export async function next(root: string): Promise<NextAction> {
  const workspace = await openWorkspace(root);
  const active = readActive(workspace.state);
  const own = active === null ? null : pointedTask(workspace, active.task);
  const alone = {
    active,
    claimed: new Set<string>(),
    packs: workspace.packs,
    uncoveredLocks: new Map<string, string>(),
  };
  if (own !== null && "problem" in own) return nextAction({ ...alone, invalid: [own], tasks: [] });
  if (own !== null && isOccupying(own.record.status)) return nextAction({ ...alone, invalid: [], tasks: [own] });
  const { invalid, tasks } = storedTasks(root, workspace.config);
  const done = await doneOnBranch(root, workspace.config.run.branch);
  const unmerged = tasks.filter((task) => task.record.status !== "done" && done.has(task.contract.id));
  const claimed = new Set([...(await claimsElsewhere(root)).keys(), ...unmerged.map((task) => task.contract.id)]);
  const uncoveredLocks = await uncoveredLockGlobs(root, tasks);
  return nextAction({ active, claimed, invalid, packs: workspace.packs, tasks, uncoveredLocks });
}

export async function listTasks(root: string, filter: TaskFilter = {}): Promise<TaskListing> {
  const workspace = await openWorkspace(root);
  const listing = storedTasks(root, workspace.config);
  const { labels, statuses } = filter;
  if (statuses === undefined && labels === undefined) return listing;
  const kept = listing.tasks.filter(
    (task) =>
      (statuses === undefined || statuses.includes(task.record.status)) &&
      (labels === undefined || hasAnyLabel(task.contract, labels)),
  );
  return { invalid: listing.invalid, tasks: kept };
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

function currentGatesHash(workspace: Workspace, contract: Contract): string | null {
  const pack = workspace.packs.find((candidate) => candidate.name === contract.pack);
  return pack === undefined ? null : gatesHash(pack, workspace.config);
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
  return template.replace(TEMPLATE_SCOPE_LINE, () => `\nscope: ${yamlList(scope)}\n`);
}

async function contractCopies(root: string, contractText: string, revision?: string): Promise<ContractProblem[]> {
  const texts = [{ text: contractText, where: "the contract" }];
  const copies = localCopyMessages(texts, await readLocalTier(root, revision));
  if (copies.length > 0) return copies.map((copy) => ({ local: copy }));
  return privateDataProblems(texts).map((problem) => ({ private: problem }));
}

function requireNoProblems(id: string, problems: readonly ContractProblem[], hint: string): void {
  if (problems.length === 0) return;
  const list = problems.map((problem) => `  - ${problemText(problem)}`).join("\n");
  const message = `The contract of "${id}" has ${problems.length} problem(s):\n${list}`;
  if (problems.some((problem) => typeof problem === "object" && "local" in problem)) {
    throw new Exit(message, `${LOCAL_COPIES_HINT}. ${hint}`, FAILURE_EXIT_CODE, { tag: LOCAL_COPY_REFUSED });
  }
  if (problems.some((problem) => typeof problem === "object")) {
    throw new Exit(message, `${PRIVATE_HINT}. ${hint}`, FAILURE_EXIT_CODE, { tag: PRIVATE_DATA_REFUSED });
  }
  throw new Exit(message, hint);
}

function problemText(problem: ContractProblem): string {
  if (typeof problem === "string") return problem;
  return "local" in problem ? problem.local : problem.private;
}

function isOccupying(status: TaskStatus): status is OccupyingStatus {
  return status === "active" || status === "blocked";
}

function pointedTask(workspace: Workspace, id: string): Task | InvalidTask | null {
  if (!taskIds(workspace.root).includes(id)) return null;
  try {
    return readTask(workspace.root, id, workspace.config).task;
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return { hint: error.hint ?? "", id, problem: error.message };
  }
}

function adoptTask(workspace: Workspace, task: Task, at: string): StartedTask {
  const id = task.contract.id;
  if (readActive(workspace.state)?.task !== id) writeActive(workspace.state, { since: at, task: id });
  return { ...instructionFor(task, packOf(workspace, task.contract)), task };
}

async function claimed(workspace: Workspace, id: string, claim: () => StartedTask): Promise<StartedTask> {
  return withLockWhile(await claimLockPath(workspace.root), CLAIM_SUBJECT, async () => {
    await requireClaimable(workspace, id);
    return claim();
  });
}

function recordUnderPointer(state: string, pointer: ActivePointer, write: () => TaskRecord): TaskRecord {
  const previous = readActive(state);
  writeActive(state, pointer);
  try {
    return write();
  } catch (error) {
    restorePointer(state, previous, pointer.task, error);
    throw error;
  }
}

function restorePointer(state: string, previous: ActivePointer | null, id: string, failure: unknown): void {
  try {
    if (previous === null) clearActive(state, id);
    else writeActive(state, previous);
  } catch (error) {
    throw new Exit(
      `Task "${id}" was not started (${errorMessage(failure)}), and the previous active pointer could not be put back: ${errorMessage(error)}`,
      "Run 'ari next' to see which task this worktree holds now",
      FAILURE_EXIT_CODE,
      { cause: failure, tag: POINTER_NOT_RESTORED },
    );
  }
}

async function releaseWorktree(workspace: Workspace, id: string): Promise<string | null> {
  try {
    withLock(await claimLockPath(workspace.root), CLAIM_SUBJECT, () => clearActive(workspace.state, id));
    return null;
  } catch (error) {
    return `Task "${id}" is done, but ari could not clear the active pointer of this worktree (${errorMessage(error)}); a pointer on a done task holds nothing, and the next 'ari task <id> --start' replaces it`;
  }
}

async function requireClaimable(workspace: Workspace, id: string): Promise<void> {
  requireFreeWorktree(workspace, id);
  await requireUnclaimed(workspace, id);
}

async function requireUnclaimed(workspace: Workspace, id: string): Promise<void> {
  const holder = (await claimsElsewhere(workspace.root)).get(id);
  if (holder !== undefined) {
    throw new Exit(
      `Task "${id}" is already held by the worktree at ${holder}`,
      "Continue it there, or run 'ari next' here for other work",
      FAILURE_EXIT_CODE,
      { tag: TASK_HELD_ELSEWHERE },
    );
  }
  const branch = workspace.config.run.branch;
  const done = await doneOnBranch(workspace.root, branch);
  if (!done.has(id) || readTask(workspace.root, id, workspace.config).task.record.status === "done") return;
  throw new Exit(
    `Task "${id}" is done on ${branch}, which is not merged here`,
    `Merge ${branch} into this branch first; 'ari run --report' shows the run`,
    FAILURE_EXIT_CODE,
    { tag: TASK_DONE_ON_BRANCH },
  );
}

async function requireCleanTree(root: string, id: string, artifacts: readonly string[]): Promise<void> {
  const changed = await changedFilesSince(root, "HEAD");
  const dirty = outsideAri(changed);
  if (dirty.length > 0) {
    const hidden = (await hiddenFiles(root)).filter((path) => dirty.includes(path));
    const reveal =
      hidden.length === 0
        ? ""
        : `; git hides ${hidden.slice(0, DIRTY_PATHS_SHOWN).join(", ")} until you run 'git update-index --no-skip-worktree <path>' or 'git update-index --no-assume-unchanged <path>', so keep local settings in an ignored file instead`;
    throw new Exit(
      `Task "${id}" cannot start with uncommitted changes outside .ari: ${shownPaths(dirty)}`,
      `Commit, stash or ignore them, then run '${startCommand(id)}'; the scope gate counts every change since the start commit${reveal}`,
    );
  }
  const strays = strayAriPaths(changed, artifacts);
  if (strays.length === 0) return;
  throw new Exit(
    `Task "${id}" cannot start with uncommitted files under .ari that are neither ari's state nor its configuration: ${shownPaths(strays)}`,
    `Commit, move or delete them, then run '${startCommand(id)}'; the scope gate checks them like any other file`,
    FAILURE_EXIT_CODE,
    { tag: "TaskStrayAriFiles" },
  );
}

function shownPaths(paths: readonly string[]): string {
  const unlisted = paths.length - DIRTY_PATHS_SHOWN;
  const more = unlisted > 0 ? ` and ${unlisted} more` : "";
  return `${paths.slice(0, DIRTY_PATHS_SHOWN).join(", ")}${more}`;
}

function requireStageContinuity(task: Task, pack: Pack): void {
  const { evidence, id } = task.record;
  const index = evidence.findIndex((entry, position) => entry.stage !== pack.stages[position]?.name);
  const passed = evidence[index];
  if (passed === undefined) return;
  throw new Exit(
    `Task "${id}" passed stage "${passed.stage}", which pack "${pack.name}" does not have as stage ${index + 1}`,
    `Keep the pack that the passed stages belong to, or create a follow-up with 'ari task --new <title>'`,
  );
}

async function uncoveredLockGlobs(root: string, tasks: readonly Task[]): Promise<Map<string, string>> {
  const locking = tasks.filter((task) => task.record.status === "ready" && task.contract.lock.length > 0);
  const globs = locking.flatMap((task) => task.contract.lock);
  const paths = Object.keys(await fileHashes(root, globs));
  return new Map(
    locking.flatMap((task): [string, string][] => {
      const glob = uncoveredLock(task.contract, paths);
      return glob === undefined ? [] : [[task.contract.id, glob]];
    }),
  );
}

function uncoveredLock(contract: Contract, paths: readonly string[]): string | undefined {
  return contract.lock.find((glob) => !paths.some((path) => matchesAny(path, [glob])));
}

function requireLockCoverage(contract: Contract, lockHashes: Record<string, string>): void {
  const uncovered = uncoveredLock(contract, Object.keys(lockHashes));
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

function requireActiveTask(workspace: Workspace, expected?: string): StoredTask {
  const id = requireActivePointer(workspace);
  if (expected !== undefined && id !== expected) {
    throw new Exit(
      `This worktree holds task "${id}", not "${expected}", so ari does not finish the stage of either`,
      "Run one 'ari run' per worktree, and leave .git/ari/active.json to ari",
    );
  }
  const stored = readTask(workspace.root, id, workspace.config);
  const { question, status } = stored.task.record;
  if (status === "active") return stored;
  if (status === "blocked") {
    throw new Exit(`Task "${id}" is blocked: ${question ?? "no question was recorded"}`, OCCUPYING_HINTS.blocked(id));
  }
  throw new Exit(`Task "${id}" is ${status}, not active`, "Run 'ari next' to see what to do");
}

function requireFrozenGates(workspace: Workspace, { contractText, task }: StoredTask): void {
  const { contract } = task;
  const hint = `Ask a person to accept the change ('${acceptCommand(contract.id)}')`;
  const tagged = { tag: FROZEN_GATES_CHANGED };
  if (hashContract(contractText) !== task.record.contractHash) {
    throw new Exit(`The contract of "${contract.id}" changed after it was frozen`, hint, FAILURE_EXIT_CODE, tagged);
  }
  if (currentGatesHash(workspace, contract) !== task.record.gatesHash) {
    throw new Exit(
      `The gates of "${contract.id}" changed after they were frozen: its pack, or the test globs, regression setup or review command of .ari/config.json`,
      hint,
      FAILURE_EXIT_CODE,
      tagged,
    );
  }
}

function requireSameStage(reviewed: TaskRecord, fresh: TaskRecord): void {
  if (reviewed.stage === fresh.stage) return;
  throw new Exit(
    `Task "${fresh.id}" moved to another stage while its approval was recorded`,
    `Review the current stage, then run 'ari approve ${fresh.id}' again`,
  );
}

async function settleTrustFirst(workspace: Workspace, stage: Stage): Promise<void> {
  const { config, root } = workspace;
  if (!canPrompt() || !stage.gates.some((gate) => STARTS_CONFIGURED_COMMANDS[gate.kind](config))) return;
  await requireTrustedConfig({ config, root }, `run the gates of stage "${stage.name}"`);
}

async function requireUnchangedJudgedTree(root: string, id: string, judged: string): Promise<void> {
  const after = await treeHash(root, [RECORD_GLOB]);
  if (after === judged) return;
  const changed = await changedFilesBetween(root, judged, after);
  if (changed.every((path) => matchesAny(path, UNJUDGED_PATHS))) return;
  throw new Exit(
    `Nothing was recorded for task "${id}": the working tree changed while the gates ran`,
    "Keep checks and invariants from writing files that git tracks or would track (ignore what they generate), then run 'ari done' again",
    FAILURE_EXIT_CODE,
    { tag: TREE_CHANGED_DURING_GATES },
  );
}

function requireUnchangedGateInputs(evaluated: TaskRecord, fresh: TaskRecord): void {
  if (stableStringify(gateInputs(evaluated)) === stableStringify(gateInputs(fresh))) return;
  throw new Exit(
    `Task "${fresh.id}" changed while its gates ran, so their result no longer applies`,
    "Run 'ari done' again; another ari command changed its status, stage, approvals, contract or frozen hashes",
  );
}

function gateInputs(record: TaskRecord): Partial<TaskRecord> & { stages: number } {
  const { approvals, attempts, base, contractHash, gatesHash, lockHashes, signatures, stage, stageTestHashes } = record;
  const { status } = record;
  const stages = record.evidence.length;
  const frozen = { approvals, attempts, base, contractHash, gatesHash, lockHashes, signatures, stage, stageTestHashes };
  return { ...frozen, stages, status };
}

function usedKnowledge(existing: readonly string[], journal: readonly JournalEvent[]): string[] {
  return [...new Set([...existing, ...contextIds(journal)])].sort(compareStrings);
}

function gateEvent(
  type: JournalEventType,
  task: Task,
  stage: Stage,
  gates: readonly GateResult[],
  at: string,
  settled: { outcome: StageClass; tree: string },
): JournalEvent {
  const failing = gates.filter((gate) => !gate.ok).map((gate) => gate.gate);
  const detail = { failing, ok: failing.length === 0, outcome: settled.outcome, stage: stage.name, tree: settled.tree };
  return { at, detail, task: task.contract.id, type };
}
