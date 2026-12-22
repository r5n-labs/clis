import { basename } from "node:path";
import { criteriaProblems } from "../../domain/contract";
import type { AriConfig, CheckSpec, Gate, GateKind, GateResult, StageEvidence, Task } from "../../domain/types";
import {
  type ArtifactFile,
  type ArtifactInput,
  artifactFile,
  artifactResult,
  isStructured,
  textArtifact,
  workingArtifact,
} from "../artifact-gate";
import { type CommandSpec, describeCheck } from "../evidence";
import { readLocalTier } from "../privacy-guard";
import { evaluateRegression } from "../regression";
import { changedFilesSince, ignoredByRules } from "../repo";
import { contractFile } from "../store";
import { fileAt } from "../task-history";
import { isTrusted, type TrustContext } from "../trust/guard";
import type { TaskHistory } from "./authority";
import { DONE, type Findings, type GateOutcome, type VerifyContext } from "./context";
import { omittedGateProblems } from "./omitted";
import { commandReviewer, eventProblems, peopleGateFindings, reviewVerdict } from "./people";
import { shortCommit } from "./record-history";
import { chosenPair, type ReferencePair, type References, stageOf } from "./reference";
import {
  changedCheckout,
  configRunner,
  failingRuns,
  gateProgress,
  guardedRun,
  notRun,
  type PlannedGate,
  settledGate,
  sharedRun,
} from "./reproduce";
import { windowChanges } from "./scope";
import type { DecisionReview } from "./signatures";
import { contractWhenPassed } from "./stage-contract";

export type Recomputed = Findings & { gates: PlannedGate[] };
export type RecomputeInput = {
  context: VerifyContext;
  history: TaskHistory;
  task: Task;
  references: References;
  otherFinishes: readonly string[];
  decisions: DecisionReview;
};

type Walk = RecomputeInput & { result: Recomputed; rangeFiles: Promise<ReadonlySet<string>> | null };
type Located<G extends Gate> = { gate: G; pair: ReferencePair };
type ArtifactDefinition = Extract<Gate, { kind: "artifact" }>;
type CommandDefinition = Extract<Gate, { kind: "command" }>;

const NOT_TRUSTED = "the configuration is not trusted here; set ARI_TRUST_CONFIG=1 in CI to recompute it";
const COMMAND = "command";
const REGRESSION = "regression";
const GITIGNORE = ".gitignore";
const PATH_SEPARATOR = "/";
const REVIEW_PROGRAMS: ReadonlySet<string> = new Set(["ari", "ariadne"]);
const LAUNCHERS: ReadonlySet<string> = new Set(["env", "bun", "bunx", "npx", "run", "x", "exec"]);
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const OPTION = "-";
const REVIEW_SUBCOMMAND = "review";
const WORDS = /\s+/;
const NO_BASE = "the record holds no base commit to run the regression checks against";
const NO_REGRESSION_CHECK = "the contract has no check with expect: regression";

export async function recomputeTask(input: RecomputeInput): Promise<Recomputed> {
  const walk: Walk = { ...input, rangeFiles: null, result: { attested: [], gates: [], problems: [] } };
  const { evidence, status } = input.task.record;
  let criteria = false;
  for (const [index, entry] of evidence.entries()) {
    const final = status === DONE && index === evidence.length - 1;
    const seen = new Map<GateKind, number>();
    for (const gate of entry.gates) {
      const position = seen.get(gate.gate) ?? 0;
      seen.set(gate.gate, position + 1);
      if (!gate.ok) continue;
      criteria ||= gate.gate === "criteria";
      await recomputeGate(walk, entry, gate, position, final);
    }
  }
  const { decisions, references, result, task } = walk;
  const contract = criteria ? criteriaProblems(task.contract) : [];
  const signed = decisions.findings();
  result.problems.push(
    ...contract.map((problem) => `the record passed the criteria gate, but the contract fails it: ${problem}`),
    ...eventProblems(task.record),
    ...omittedGateProblems(task, references),
    ...signed.problems,
  );
  result.attested.push(...signed.attested);
  return result;
}

async function recomputeGate(
  walk: Walk,
  entry: StageEvidence,
  gate: GateResult,
  position: number,
  final: boolean,
): Promise<void> {
  const { decisions, references, result, task } = walk;
  switch (gate.gate) {
    case "approval":
    case "review":
      peopleGateFindings({ findings: result, record: task.record, references, review: decisions }, entry, gate);
      return;
    case "artifact":
      await artifactGate(walk, entry, gate, position);
      return;
    case "regression":
      await regressionGate(walk, entry.stage, gate);
      return;
    case "command":
      commandGate(walk, entry.stage, gate, position);
      return;
    case "tests-unchanged":
      attest(walk, gate.gate, entry.stage, `the test files at the start of stage "${entry.stage}" are not in git`);
      return;
    case "checks":
      if (!final) expectedFailures(walk, entry.stage, gate);
      return;
    case "criteria":
    case "invariants":
    case "scope":
    case "locked":
      return;
  }
}

async function artifactGate(walk: Walk, entry: StageEvidence, recorded: GateResult, position: number): Promise<void> {
  const { stage } = entry;
  const located = locate(walk, stage, "artifact", position, isArtifact);
  if (located === null) return;
  const { context, result, task } = walk;
  const path = artifactFile(located.gate.path, task.contract.id);
  const file = await artifactAt(walk, path);
  if (file === null && (await ignoredByRules(context.root, path))) {
    const changed = await changedIgnoreFiles(walk, path);
    if (changed.length === 0) {
      attest(walk, "artifact", stage, `${path} is ignored by git at ${shortCommit(context.window.head)}`);
      return;
    }
    const details = changed.map((ignore) => `${path} is ignored only through ${ignore}, which changed in this range`);
    result.gates.push(settledGate(recorded, { current: false, details }));
    return;
  }
  const tier =
    context.window.mode === "local" && isStructured(located.gate)
      ? await readLocalTier(context.root, walk.history.base.commit ?? undefined)
      : null;
  const input: ArtifactInput = { contract: task.contract, file, gate: located.gate, path, tier };
  const traced = artifactResult(input);
  const outcome =
    traced.ok || located.gate.traceable !== true ? traced : await tracedWhenPassed(walk, entry, input, traced);
  const details = outcome.ok ? [] : [outcome.summary, ...outcome.details];
  result.gates.push(settledGate(recorded, { current: outcome.ok, details }));
}

async function tracedWhenPassed(
  walk: Walk,
  entry: StageEvidence,
  input: ArtifactInput,
  traced: GateResult,
): Promise<GateResult> {
  const { context, history, task } = walk;
  const { path } = input;
  const then = await contractWhenPassed(context, history, task.record, entry.at);
  if (then.kind === "unchanged") return traced;
  if (then.kind === "missing") {
    const unknown = `the record accepts a contract change at ${then.accepted}, after stage "${entry.stage}" passed, but git holds no earlier contract of the task to trace ${path} against`;
    return { ...traced, details: [...traced.details, unknown] };
  }
  const retried = artifactResult({ ...input, contract: then.contract });
  if (!retried.ok) return traced;
  const source = `${contractFile(task.contract.id)} at ${shortCommit(then.commit)}`;
  attest(
    walk,
    "artifact",
    entry.stage,
    `the contract changed after stage "${entry.stage}" passed (accepted at ${then.accepted}); ${path} is traced against the criteria of ${source}`,
  );
  return retried;
}

async function artifactAt({ context, history }: Walk, path: string): Promise<ArtifactFile | null> {
  if (context.window.mode === "local") return workingArtifact(context.root, path);
  const text = await fileAt(context.root, history.finish?.commit ?? context.window.head, path);
  return text === null ? null : textArtifact(text);
}

async function changedIgnoreFiles(walk: Walk, path: string): Promise<string[]> {
  const { root, window } = walk.context;
  walk.rangeFiles ??= changedFilesSince(root, window.fork ?? window.head).then((files) => new Set(files));
  const changed = await walk.rangeFiles;
  return ignoreFilesOn(path).filter((ignore) => changed.has(ignore));
}

function ignoreFilesOn(path: string): string[] {
  const directories = path.split(PATH_SEPARATOR).slice(0, -1);
  const nested = directories.map((_, index) => [...directories.slice(0, index + 1), GITIGNORE].join(PATH_SEPARATOR));
  return [GITIGNORE, ...nested];
}

async function regressionGate(walk: Walk, stage: string, recorded: GateResult): Promise<void> {
  const { context, history, references, result, task } = walk;
  if (history.frozen.base === null) {
    result.gates.push(settledGate(recorded, { current: false, details: [NO_BASE] }));
    return;
  }
  const { commit, missing, older, standIn } = history.base;
  for (const reason of [missing, older]) if (reason !== null) attest(walk, "regression", stage, reason);
  if (commit === null) return;
  const config = chosenPair(references)?.config ?? context.config;
  const { setup } = config.regression;
  if (setup.length > 0 && !isTrusted({ config, root: context.root }, setup)) {
    attest(walk, "regression", stage, NOT_TRUSTED);
    return;
  }
  const changes = await windowChanges(context, history, task, walk.otherFinishes);
  if (changes.problem !== null) {
    result.gates.push(settledGate(recorded, { current: false, details: [changes.problem] }));
    return;
  }
  const against = standIn === null ? null : `the regression checks ran against ${standIn}`;
  if (context.window.mode === "local" && !task.contract.checks.some(isRegressionCheck)) {
    const outcome: GateOutcome = {
      current: false,
      details: [NO_REGRESSION_CHECK, ...(against === null ? [] : [against])],
    };
    result.gates.push({ recorded, runs: true, settle: async () => outcome, stage, starts: false });
    return;
  }
  const settle = (): Promise<GateOutcome> => regressionOutcome(walk, { against, commit }, config, changes.files);
  result.gates.push({ recorded, runs: true, settle, stage, starts: true });
}

function isRegressionCheck({ expect }: CheckSpec): boolean {
  return expect === "regression";
}

async function regressionOutcome(
  { context, task }: Walk,
  base: { commit: string; against: string | null },
  config: AriConfig,
  changedFiles: readonly string[],
): Promise<GateOutcome> {
  const { checkout, root } = context;
  const id = task.contract.id;
  if (checkout.disturbance !== null) return { current: false, details: [notRun(REGRESSION, checkout.disturbance)] };
  const progress = gateProgress(context, id, REGRESSION);
  const { changed, value } = await guardedRun(context, id, REGRESSION, () =>
    evaluateRegression({ base: base.commit, changedFiles, config, contract: task.contract, progress, root }),
  );
  const against = base.against === null ? [] : [base.against];
  const details = value.ok ? [] : [value.summary, ...value.details, ...against];
  return {
    current: value.ok,
    details: changed === null ? details : [...details, changedCheckout(REGRESSION, changed)],
    failing: failingRuns(value.checks),
  };
}

function commandGate(walk: Walk, stage: string, recorded: GateResult, position: number): void {
  const located = locate(walk, stage, "command", position, isCommand);
  if (located === null) return;
  const { context, result, task } = walk;
  const { run } = located.gate;
  if (isReviewCommand(run)) {
    attest(walk, "command", stage, reviewVerdict(commandReviewer(run)));
    return;
  }
  const trust: TrustContext = { config: located.pair.config, root: context.root };
  if (!isTrusted(trust, [run])) {
    attest(walk, "command", stage, NOT_TRUSTED);
    return;
  }
  const spec: CommandSpec = { name: COMMAND, run, timeoutSeconds: located.pair.config.checkTimeoutSeconds };
  const settle = (): Promise<GateOutcome> => commandOutcome(context, task.contract.id, spec, trust);
  result.gates.push({ recorded, runs: true, settle, stage, starts: true });
}

async function commandOutcome(
  context: VerifyContext,
  id: string,
  spec: CommandSpec,
  trust: TrustContext,
): Promise<GateOutcome> {
  const shared = await sharedRun(context, { gate: COMMAND, task: id }, spec, "pass", configRunner(trust));
  if (shared === null) return { current: false, details: [notRun(COMMAND, context.checkout.disturbance)] };
  const now = { ...shared.evidence, name: COMMAND };
  const changed = shared.changed === null ? [] : [changedCheckout(COMMAND, shared.changed)];
  return { current: now.ok, details: now.ok ? changed : [...changed, describeCheck(now)], failing: failingRuns([now]) };
}

function isReviewCommand(run: string): boolean {
  const words = run.trim().split(WORDS);
  const start = words.findIndex((word) => !LAUNCHERS.has(word) && !ASSIGNMENT.test(word) && !word.startsWith(OPTION));
  const program = basename(words[start] ?? "");
  return REVIEW_PROGRAMS.has(program) && words[start + 1] === REVIEW_SUBCOMMAND;
}

function expectedFailures(walk: Walk, stage: string, gate: GateResult): void {
  for (const check of gate.checks) {
    if (check.expect !== "fail") continue;
    attest(walk, "checks", stage, `${check.name} was expected to fail in stage "${stage}"; HEAD is past that stage`);
  }
}

function locate<G extends Gate>(
  walk: Walk,
  stage: string,
  kind: GateKind,
  position: number,
  is: (gate: Gate) => gate is G,
): Located<G> | null {
  const { references, result } = walk;
  const pair = chosenPair(references);
  const gate = pair === null ? undefined : stageOf(pair, stage)?.gates.filter(is)[position];
  if (pair !== null && gate !== undefined) return { gate, pair };
  const reason =
    pair === null
      ? `no commit that verify reads holds the pack "${references.pack}"`
      : `the pack "${references.pack}" at ${shortCommit(pair.commit)} has no such gate`;
  result.problems.push(`the ${kind} gate of stage "${stage}" cannot be recomputed: ${reason}`);
  return null;
}

function attest(walk: Walk, gate: GateKind, stage: string, reason: string): void {
  walk.result.attested.push({ gate, reason, stage });
}

function isArtifact(gate: Gate): gate is ArtifactDefinition {
  return gate.kind === "artifact";
}

function isCommand(gate: Gate): gate is CommandDefinition {
  return gate.kind === "command";
}
