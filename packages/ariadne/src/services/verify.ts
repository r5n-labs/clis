import { existsSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { parseConfig } from "../domain/config";
import { availablePacks } from "../domain/packs";
import { changesAfterDone } from "../domain/record";
import type { AriConfig, GateKind, GateResult, Task, TaskRecord } from "../domain/types";
import { designArtifacts } from "./ari-paths";
import type { CheckRun, Notify } from "./evidence";
import { evidenceProblems, reproducibleGates } from "./evidence-integrity";
import {
  currentGates,
  finishedGates,
  type GateReference,
  type GatesLoader,
  matchesFrozenGates,
} from "./finished-gates";
import { headCommit } from "./repo";
import { ARI_DIRECTORY, listProjectPacks, readConfig, readTask, recordFile, taskIds } from "./store";
import { hasCommit } from "./task-history";
import { continuityProblems, isNotesOnly, type TaskHistory, taskHistory } from "./verify/authority";
import { checkoutGuard } from "./verify/checkout";
import { type ConfigChange, configChanges } from "./verify/config-changes";
import {
  type AttestedGate,
  DONE,
  type Findings,
  type GateOutcome,
  UNFINISHED,
  type VerifyContext,
  type VerifyWindow,
} from "./verify/context";
import { type CoverageLabel, coverage, type UncoveredChange } from "./verify/coverage";
import { lostDoneTasks } from "./verify/deleted";
import { localIds, localWindow } from "./verify/local";
import { lockedOutcome } from "./verify/locks";
import { recomputeTask } from "./verify/recompute";
import { chosenPair, gatesOf, type References, referenceGates } from "./verify/reference";
import {
  notRerun,
  type PlannedGate,
  plannedGate,
  reproducedTask,
  runsNoCommand,
  startsCommand,
} from "./verify/reproduce";
import { type ScopeBasis, scopeOutcome } from "./verify/scope";
import { allWindow, baseWindow, changedTaskIds, doneIds, HEAD, startPositions } from "./verify/selection";
import { decisionReview, signingSource } from "./verify/signatures";

export type { CheckRun } from "./evidence";
export type { ConfigChange } from "./verify/config-changes";
export type { AttestedGate } from "./verify/context";
export {
  type CoverageRefusal,
  GIT_TOO_OLD,
  isCoverageRefusal,
  OCTOPUS_MERGE,
  type UncoveredChange,
} from "./verify/coverage";
export { shortCommit } from "./verify/record-history";
export { REF_CONFIG_INVALID, rangePolicy } from "./verify/ref-config";
export { NOT_RERUN } from "./verify/reproduce";
export type VerifyMode = { kind: "base"; ref: string } | { kind: "all" } | { kind: "local" };
export type VerifyOptions = { notify?: Notify };
export type GateVerification = {
  gate: GateKind;
  recorded: boolean;
  current: boolean;
  ok: boolean;
  details: string[];
  failing?: CheckRun[];
};
export type TaskVerification = {
  task: string;
  status: string;
  stage: string | null;
  ok: boolean;
  gates: GateVerification[];
  problems: string[];
  attested: AttestedGate[];
};
export type VerifyReport = {
  mode: VerifyMode["kind"];
  ref: string | null;
  tasks: TaskVerification[];
  failed: string[];
  configChanges: ConfigChange[];
  uncovered: UncoveredChange[];
};

type Summary = { task: string; status: string };
type Snapshot = { task: Task; contractText: string };
type Listing = { tasks: Map<string, Snapshot>; invalid: Map<string, string> };
type Plan = {
  summary: Summary;
  stage: string | null;
  problems: string[];
  gates: PlannedGate[];
  start: string | null;
  attested: AttestedGate[];
};

const INVALID_STATUS = "invalid";
const NO_EVIDENCE = "the task is done but has no stage evidence";
const NO_FINDINGS: Findings = { attested: [], problems: [] };

export async function verify(root: string, mode: VerifyMode, options: VerifyOptions = {}): Promise<VerifyReport> {
  const ref = mode.kind === "base" ? mode.ref : null;
  const empty: VerifyReport = { configChanges: [], failed: [], mode: mode.kind, ref, tasks: [], uncovered: [] };
  const initialised = existsSync(join(root, ARI_DIRECTORY));
  if (!initialised && !(await hasCommit(root, HEAD))) return empty;
  const config = initialised ? readConfig(root) : parseConfig({});
  const window = await windowOf(root, mode, await headCommit(root));
  if (!initialised && !window.ranged) return empty;
  const listing: Listing = initialised ? listingOf(root, config) : { invalid: new Map(), tasks: new Map() };
  const packs = initialised ? availablePacks(listProjectPacks(root)) : [];
  const signing = await signingSource(root, window, coverageLabel(mode));
  const context: VerifyContext = {
    checkout: checkoutGuard(),
    config,
    gates: new Map(),
    notify: options.notify,
    packs,
    results: new Map(),
    root,
    signing,
    trees: new Map(),
    window,
  };
  const byId = new Map([...listing.tasks].map(([id, snapshot]) => [id, snapshot.task]));
  const selected = initialised ? await selectedIds(root, window, byId) : [];
  const covered = await coverage(context, coverageLabel(mode), new Set(selected));
  const ids = [...selected, ...covered.tasks.filter((id) => !selected.includes(id))];
  const histories = new Map<string, TaskHistory>();
  for (const id of ids) {
    const task = byId.get(id);
    if (task !== undefined) histories.set(id, await taskHistory(root, window, task.record));
  }

  const plans = new Map<string, Plan>();
  for (const id of ids) {
    const snapshot = listing.tasks.get(id);
    const history = histories.get(id);
    if (snapshot !== undefined && history !== undefined) {
      plans.set(id, await planTask(context, snapshot, history, otherFinishes(histories, id)));
      continue;
    }
    const problem = listing.invalid.get(id) ?? orphanProblem(root, id);
    if (problem !== null) plans.set(id, invalidPlan(id, [problem], INVALID_STATUS));
  }
  for (const [id, problems] of await lostDoneTasks(context, ids, histories)) {
    const known = plans.get(id);
    plans.set(
      id,
      known === undefined
        ? invalidPlan(id, problems, byId.get(id)?.record.status ?? INVALID_STATUS)
        : { ...known, gates: known.gates.filter(runsNoCommand), problems: [...known.problems, ...problems] },
    );
  }

  const configured = await configChanges(root, window);
  const tasks = await settleInOrder(context, mode.kind === "local" ? withoutCommands(plans) : plans);
  const failed = tasks.filter((task) => !task.ok).map((task) => task.task);
  return { configChanges: configured, failed, mode: mode.kind, ref, tasks, uncovered: covered.uncovered };
}

function coverageLabel(mode: VerifyMode): CoverageLabel {
  return mode.kind === "base"
    ? { command: `ari verify --base ${mode.ref}`, ref: mode.ref }
    : { command: "ari verify", ref: null };
}

function withoutCommands(plans: ReadonlyMap<string, Plan>): Map<string, Plan> {
  return new Map([...plans].map(([id, plan]) => [id, skippedCommands(plan)]));
}

function skippedCommands(plan: Plan): Plan {
  const starting = plan.gates.filter(startsCommand);
  if (starting.length === 0) return plan;
  const gates = plan.gates.filter((gate) => !startsCommand(gate));
  return { ...plan, attested: [...plan.attested, ...notRerun(starting)], gates };
}

async function settleInOrder(context: VerifyContext, plans: ReadonlyMap<string, Plan>): Promise<TaskVerification[]> {
  const running = [...plans.values()].filter((plan) => plan.gates.some(startsCommand));
  const positions = running.length > 1 ? await startPositions(context.root, context.window) : new Map<string, number>();
  const position = ({ start }: Plan): number =>
    (start === null ? undefined : positions.get(start)) ?? Number.MAX_SAFE_INTEGER;
  const settled = new Map<Plan, TaskVerification>();
  for (const plan of [...plans.values()].sort((left, right) => position(left) - position(right))) {
    settled.set(plan, await settle(plan));
  }
  return [...plans.values()].flatMap((plan) => settled.get(plan) ?? []);
}

async function windowOf(root: string, mode: VerifyMode, head: string): Promise<VerifyWindow> {
  switch (mode.kind) {
    case "all":
      return allWindow(head);
    case "base":
      return baseWindow(root, mode.ref, head);
    case "local":
      return localWindow(root, head);
  }
}

function listingOf(root: string, config: AriConfig): Listing {
  const listing: Listing = { invalid: new Map(), tasks: new Map() };
  for (const id of taskIds(root)) {
    try {
      const { contractText, task } = readTask(root, id, config);
      listing.tasks.set(id, { contractText, task });
    } catch (error) {
      if (!(error instanceof Exit)) throw error;
      listing.invalid.set(id, error.message);
    }
  }
  return listing;
}

async function selectedIds(root: string, window: VerifyWindow, readable: ReadonlyMap<string, Task>): Promise<string[]> {
  switch (window.mode) {
    case "all":
      return doneIds(root, window.head, readable);
    case "base":
      return changedTaskIds(root, window, readable);
    case "local":
      return localIds(root, window, readable);
  }
}

function otherFinishes(histories: ReadonlyMap<string, TaskHistory>, id: string): string[] {
  return [...histories].flatMap(([other, history]) =>
    other === id || history.commits === null ? [] : [history.commits.finished],
  );
}

function orphanProblem(root: string, id: string): string | null {
  const file = recordFile(id);
  return existsSync(join(root, file)) ? `${file} has a record but no contract` : null;
}

function invalidPlan(id: string, problems: string[], status: string): Plan {
  return { attested: [], gates: [], problems, stage: null, start: null, summary: { status, task: id } };
}

async function planTask(
  context: VerifyContext,
  { contractText, task }: Snapshot,
  history: TaskHistory,
  finishes: readonly string[],
): Promise<Plan> {
  const { contract, record } = task;
  const summary: Summary = { status: record.status, task: contract.id };
  const start = history.authority?.commit ?? null;
  const evidence = record.evidence.at(-1);
  const done = record.status === DONE;
  if (evidence === undefined && done) {
    return { attested: [], gates: [], problems: [NO_EVIDENCE], stage: null, start, summary };
  }
  const continuity = await continuityProblems(context, history, record, { parsed: contract, text: contractText });
  const stage = evidence?.stage ?? null;
  if (isNotesOnly(context.window, history, record, contractText)) {
    return { attested: [], gates: [], problems: continuity, stage, start, summary };
  }
  const reproduced = await reproducedTask(context, history, task, contractText);
  const references = await referenceGates(context, history, reproduced);
  const [primary, ...frozen] =
    evidence === undefined
      ? []
      : [...(await referencesOf(context, history, reproduced)), ...exactReference(references)];
  const found = primary === undefined ? [] : evidenceProblems(reproduced, primary);
  const againstFrozen = [...new Set(frozen.flatMap((reference) => evidenceProblems(reproduced, reference)))].filter(
    (problem) => !found.includes(problem),
  );
  const basis: ScopeBasis = {
    artifacts: designArtifacts(chosenPair(references)?.pack ?? null, contract.id),
    otherFinishes: finishes,
  };
  const gates: PlannedGate[] = [];
  const selecting = chosenPair(references)?.pack ?? primary?.pack ?? null;
  for (const gate of primary === undefined ? [] : reproducibleGates(reproduced, primary, selecting)) {
    const planned = await plannedGate(context, history, reproduced, gate, basis, judgedStage(record, gate.gate));
    if (planned !== null) gates.push(planned);
  }
  const current = currentStageName(references, record);
  const unfinished = UNFINISHED.has(record.status)
    ? await unfinishedFindings(context, history, reproduced, gates, basis, current)
    : NO_FINDINGS;
  const decisions = await decisionReview(context.signing, history, record, current);
  const recomputed = await recomputeTask({
    context,
    decisions,
    history,
    otherFinishes: finishes,
    references,
    task: reproduced,
  });
  const judged = gates.flatMap(({ attested, recorded }) =>
    attested === undefined
      ? []
      : [{ gate: recorded.gate, reason: attested, stage: judgedStage(record, recorded.gate) }],
  );
  return {
    attested: [...acceptedChange(record), ...recomputed.attested, ...judged, ...unfinished.attested],
    gates: [...gates, ...recomputed.gates],
    problems: [...continuity, ...found, ...againstFrozen, ...unfinished.problems, ...recomputed.problems],
    stage,
    start,
    summary,
  };
}

function acceptedChange(record: TaskRecord): AttestedGate[] {
  const accepted = changesAfterDone(record).at(-1);
  const stage = record.evidence.at(-1)?.stage;
  if (accepted === undefined || stage === undefined) return [];
  const reason = `a person accepted a change of the contract at ${accepted.at}, after the task finished; its checks and invariants are judged against the accepted contract, not the commands of the stage evidence`;
  return [{ gate: "checks", reason, stage }];
}

function judgedStage(record: TaskRecord, kind: GateKind): string {
  const entry = record.evidence.findLast((candidate) => candidate.gates.some((gate) => gate.gate === kind));
  return entry?.stage ?? record.evidence.at(-1)?.stage ?? "";
}

function currentStageName(references: References, record: TaskRecord): string {
  return chosenPair(references)?.pack.stages[record.stage]?.name ?? record.evidence.at(-1)?.stage ?? "";
}

function exactReference({ exact }: References): GateReference[] {
  return exact === null ? [] : [{ exact: true, pack: exact.pack }];
}

async function referencesOf(context: VerifyContext, history: TaskHistory, task: Task): Promise<GateReference[]> {
  const commits = [history.authority?.commit ?? null, history.started?.commit ?? null, history.finish?.commit ?? null];
  const load: GatesLoader = (commit) => gatesOf(context, commit, task.contract.pack);
  if (context.window.mode === "all") return [await finishedGates(task, context, commits, load)];
  const current = currentGates(context, task);
  if (current.pack === null || task.record.gatesHash === null || matchesFrozenGates(context, task)) return [current];
  const frozen = await finishedGates(task, null, commits, load);
  return frozen.pack === null ? [current] : [current, frozen];
}

async function unfinishedFindings(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  gates: readonly PlannedGate[],
  basis: ScopeBasis,
  stage: string,
): Promise<Findings> {
  const shown = new Set(gates.map((gate) => gate.recorded.gate));
  const scope = shown.has("scope") ? null : await scopeOutcome(context, history, task, basis);
  const locks =
    shown.has("locked") || task.contract.lock.length === 0 ? null : await lockedOutcome(context, history, task);
  const judged: [GateKind, GateOutcome | null][] = [
    ["scope", scope],
    ["locked", locks],
  ];
  return {
    attested: judged.flatMap(([gate, outcome]) =>
      outcome?.attested === undefined ? [] : [{ gate, reason: outcome.attested, stage }],
    ),
    problems: judged.flatMap(([, outcome]) => outcome?.details ?? []),
  };
}

async function settle(plan: Plan): Promise<TaskVerification> {
  const gates: GateVerification[] = [];
  for (const gate of plan.gates) gates.push(verification(gate.recorded, await gate.settle()));
  const ok = plan.problems.length === 0 && gates.every((gate) => gate.ok);
  return { ...plan.summary, attested: plan.attested, gates, ok, problems: plan.problems, stage: plan.stage };
}

function verification(recorded: GateResult, outcome: GateOutcome): GateVerification {
  const ok = outcome.current === recorded.ok && outcome.details.length === 0;
  const gate = { current: outcome.current, details: outcome.details, gate: recorded.gate, ok, recorded: recorded.ok };
  const failing = outcome.failing ?? [];
  return failing.length === 0 ? gate : { ...gate, failing };
}
