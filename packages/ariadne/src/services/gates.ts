import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { criteriaProblems, selectChecks } from "../domain/contract";
import { matchesAny } from "../domain/glob";
import { sha256Hex } from "../domain/hash";
import { type AriFileHeld, ariFilesHeld, reviewSummary } from "../domain/outcomes";
import { reviewLimit, reviewLimitDetail } from "../domain/review-limit";
import type {
  Approval,
  AriConfig,
  CheckSelection,
  Contract,
  Gate,
  GateResult,
  Pack,
  ReviewedState,
  Stage,
  Task,
} from "../domain/types";
import { ALLOWED_SIGNERS_PATH, designArtifacts, scopedPaths } from "./ari-paths";
import { type ArtifactGate, artifactFile, artifactResult, isStructured, workingArtifact } from "./artifact-gate";
import { countedApprovals } from "./decisions/local-check";
import {
  type CommandSpec,
  failingChecks,
  gateResult,
  plural,
  runConfigSpecs,
  runSpecs,
  type StageExpectation,
} from "./evidence";
import { targetAt } from "./paths";
import { changedAriFileProblems, readLocalTier } from "./privacy-guard";
import { evaluateRegression } from "./regression";
import { changedFilesSince, fileHashes, treeHash } from "./repo";
import { agentReviewGate } from "./review/run";
import type { Ledger } from "./run-ledger/ledger";
import { isAriPath } from "./store";
import { requireTrustedConfig } from "./trust/guard";

export { type ArtifactGate, artifactFile } from "./artifact-gate";
export type StageInput = { root: string; task: Task; pack: Pack; config: AriConfig; ledger?: Ledger | null };

type GateContext = StageInput & { stage: Stage; changedFiles: () => Promise<string[]> };
type ReviewKind = Extract<Gate["kind"], "approval" | "review">;
type ReviewGate = Extract<Gate, { kind: ReviewKind }>;
type OtherGate = Exclude<Gate, ReviewGate>;
type Recheck = (final: ReviewedState) => GateResult;
type Reviewed = { result: GateResult; recheck: Recheck | null };
type Reviewer = { action: string; changed: (review: GateResult) => GateResult; run: () => Promise<GateResult> };
type StageApprovals = { recorded: readonly Approval[]; signed: readonly Approval[] | null };

const OUTSIDE_APPROVAL = [".ari/tasks/**", ".ari/knowledge/**"];
const PRIVACY_GATES: readonly Gate["kind"][] = ["scope", "artifact"];
const REVIEW_KINDS: readonly Gate["kind"][] = ["approval", "review"];
const CHANGED_DURING_REVIEW = "the working tree changed while the review ran";
const CHANGED_AFTER_REVIEW = "the working tree changed while the gates after the review ran";
const REVIEW_COMMAND_ACTION = "run review.command";

export async function evaluateStage(input: StageInput): Promise<GateResult[]> {
  const stage = currentStage(input.task, input.pack);
  const changedFiles = (): Promise<string[]> => changedFilesSince(input.root, requireBase(input.task));
  const context: GateContext = { ...input, changedFiles, stage };
  const results: GateResult[] = [];
  const rechecks: { index: number; recheck: Recheck }[] = [];
  const last = stage.gates.length - 1;
  for (const [index, gate] of stage.gates.entries()) {
    if (!isReview(gate)) {
      results.push(await evaluateGate(gate, context));
      continue;
    }
    const reviewed = await reviewedGate(gate.kind, context, index === last);
    results.push(reviewed.result);
    if (reviewed.recheck !== null) rechecks.push({ index, recheck: reviewed.recheck });
  }
  if (rechecks.length > 0) {
    const final = await currentState(context);
    for (const { index, recheck } of rechecks) results[index] = recheck(final);
  }
  return withAriFileProblems(results, context);
}

async function withAriFileProblems(results: GateResult[], context: GateContext): Promise<GateResult[]> {
  const { root, stage, task } = context;
  const except = stage.gates.flatMap((gate) =>
    gate.kind === "artifact" && isStructured(gate) ? [artifactFile(gate.path, task.contract.id)] : [],
  );
  const found = await changedAriFileProblems(root, requireBase(task), await context.changedFiles(), except);
  if (found.problems.length === 0) return results;
  const index = carrierOf(results);
  const carried = results[index];
  if (carried === undefined) return results;
  const held = [heldText(found.local, "local text"), heldText(found.private, "private data")].filter(
    (text) => text !== null,
  );
  const failed = {
    ...carried,
    details: [...carried.details, ...found.problems],
    ok: false,
    summary: `${carried.summary}; ${held.join("; ")}`,
  };
  return results.map((result, position) => (position === index ? failed : result));
}

function carrierOf(results: readonly GateResult[]): number {
  const named = PRIVACY_GATES.map((kind) => results.findIndex((result) => result.gate === kind)).find(
    (index) => index >= 0,
  );
  const verdict = results.findIndex((result) => !REVIEW_KINDS.includes(result.gate));
  return named ?? Math.max(verdict, 0);
}

function heldText(files: number, held: AriFileHeld): string | null {
  return files === 0 ? null : ariFilesHeld(files, held);
}

export function currentStage(task: Task, pack: Pack): Stage {
  const stage = pack.stages[task.record.stage];
  if (stage) return stage;
  throw new Exit(
    `Task "${task.contract.id}" is at stage ${task.record.stage}, but pack "${pack.name}" has ${pack.stages.length}`,
    `Restore the stages of pack "${pack.name}", or amend the task's pack`,
  );
}

export async function scopedTestHashes(
  root: string,
  config: AriConfig,
  contract: Contract,
): Promise<Record<string, string>> {
  const hashes = await fileHashes(root, config.testGlobs);
  return Object.fromEntries(
    Object.entries(hashes).filter(([path]) => !isAriPath(path) && matchesAny(path, contract.scope)),
  );
}

export async function reviewedState(root: string, stage: Stage, id: string): Promise<ReviewedState> {
  const artifacts = stage.gates.flatMap((gate) => (gate.kind === "artifact" ? [artifactFile(gate.path, id)] : []));
  const hashes = artifacts.flatMap((path) => {
    const file = join(root, path);
    return targetAt(file)?.isFile() ? [[path, sha256Hex(readFileSync(file))]] : [];
  });
  return { artifactHashes: Object.fromEntries(hashes), treeHash: await treeHash(root, OUTSIDE_APPROVAL) };
}

export function hashDifferences(expected: Record<string, string>, actual: Record<string, string>): string[] {
  const paths = [...new Set([...Object.keys(expected), ...Object.keys(actual)])].sort(compareStrings);
  return paths.flatMap((path) => {
    const before = expected[path];
    const after = actual[path];
    if (before === after) return [];
    if (before === undefined) return [`added ${path}`];
    return after === undefined ? [`deleted ${path}`] : [`changed ${path}`];
  });
}

async function evaluateGate(gate: OtherGate, context: GateContext): Promise<GateResult> {
  switch (gate.kind) {
    case "criteria":
      return criteriaGate(context.task.contract);
    case "checks":
      return checksGate(gate.select, gate.expect, context);
    case "invariants":
      return invariantsGate(context);
    case "scope":
      return scopeGate(context);
    case "locked":
      return lockedGate(context);
    case "tests-unchanged":
      return testsUnchangedGate(context);
    case "regression":
      return evaluateRegression({
        base: requireBase(context.task),
        changedFiles: await context.changedFiles(),
        config: context.config,
        contract: context.task.contract,
        root: context.root,
      });
    case "artifact":
      return artifactGate(gate, context);
    case "command":
      return commandGate(gate.run, context);
  }
}

function criteriaGate(contract: Contract): GateResult {
  const problems = criteriaProblems(contract);
  const summary =
    problems.length === 0
      ? `${contract.criteria.length} ${plural(contract.criteria.length, "criterion", "criteria")} bound to existing checks`
      : `${problems.length} criteria ${plural(problems.length, "problem", "problems")}`;
  return gateResult("criteria", problems.length === 0, summary, problems);
}

async function checksGate(select: CheckSelection, expect: StageExpectation, context: GateContext): Promise<GateResult> {
  const selected = selectChecks(context.task.contract, select);
  if (selected.length === 0) return gateResult("checks", false, `no check matches the selection "${select}"`);
  const evidence = await runSpecs(selected, expect, context.root);
  const failing = failingChecks(evidence);
  const verb = expect === "pass" ? "passed" : "failed as expected";
  const summary = `${evidence.length - failing.length} of ${evidence.length} ${plural(evidence.length, "check", "checks")} ${verb}`;
  return gateResult("checks", failing.length === 0, summary, failing, evidence);
}

async function invariantsGate(context: GateContext): Promise<GateResult> {
  const specs: CommandSpec[] = context.task.contract.invariants.map((run, index) => ({
    name: `invariants[${index}]`,
    run,
    timeoutSeconds: context.config.checkTimeoutSeconds,
  }));
  const evidence = await runSpecs(specs, "pass", context.root);
  const failing = failingChecks(evidence);
  const summary = `${evidence.length - failing.length} of ${evidence.length} ${plural(evidence.length, "invariant", "invariants")} passed`;
  return gateResult("invariants", failing.length === 0, summary, failing, evidence);
}

async function scopeGate(context: GateContext): Promise<GateResult> {
  const changed = scopedPaths(await context.changedFiles(), designArtifacts(context.pack, context.task.contract.id));
  const outside = changed.filter((path) => !matchesAny(path, context.task.contract.scope));
  const summary =
    outside.length === 0
      ? `${changed.length} changed ${plural(changed.length, "file", "files")} inside the scope`
      : `${outside.length} of ${changed.length} changed ${plural(changed.length, "file", "files")} outside the scope`;
  return gateResult("scope", outside.length === 0, summary, outside);
}

async function lockedGate(context: GateContext): Promise<GateResult> {
  const current = await fileHashes(context.root, context.task.contract.lock);
  const differences = hashDifferences(context.task.record.lockHashes, current);
  const count = Object.keys(context.task.record.lockHashes).length;
  const summary =
    differences.length === 0
      ? `${count} locked ${plural(count, "file", "files")} unchanged`
      : `${differences.length} locked ${plural(differences.length, "file", "files")} changed`;
  return gateResult("locked", differences.length === 0, summary, differences);
}

async function testsUnchangedGate(context: GateContext): Promise<GateResult> {
  const current = await scopedTestHashes(context.root, context.config, context.task.contract);
  const differences = hashDifferences(context.task.record.stageTestHashes, current);
  const count = Object.keys(context.task.record.stageTestHashes).length;
  const summary =
    differences.length === 0
      ? `${count} test ${plural(count, "file", "files")} unchanged since the stage started`
      : `${differences.length} test ${plural(differences.length, "file", "files")} changed since the stage started`;
  return gateResult("tests-unchanged", differences.length === 0, summary, differences);
}

async function artifactGate(gate: ArtifactGate, context: GateContext): Promise<GateResult> {
  const { contract } = context.task;
  const path = artifactFile(gate.path, contract.id);
  const tier = isStructured(gate) ? await readLocalTier(context.root, requireBase(context.task)) : null;
  return artifactResult({ contract, file: workingArtifact(context.root, path), gate, path, tier });
}

function isReview(gate: Gate): gate is ReviewGate {
  return REVIEW_KINDS.includes(gate.kind);
}

async function reviewedGate(kind: ReviewKind, context: GateContext, last: boolean): Promise<Reviewed> {
  const reviewer = kind === "review" ? reviewerOf(context) : null;
  if (reviewer === null) return approvalGate(kind, context, last);
  await requireTrustedConfig({ config: context.config, root: context.root }, reviewer.action);
  const before = await currentState(context);
  const review = await reviewer.run();
  if (!review.ok) return { recheck: null, result: review };
  const after = await currentState(context);
  if (!sameState(before, after)) return { recheck: null, result: reviewer.changed(review) };
  const recheck = (final: ReviewedState): GateResult =>
    sameState(after, final) ? review : gateResult(kind, false, CHANGED_AFTER_REVIEW, [], review.checks);
  return { recheck: last ? null : recheck, result: review };
}

function reviewerOf(context: GateContext): Reviewer | null {
  const { agent, command } = context.config.review;
  if (agent !== undefined) {
    return {
      action: `start the agent "${agent}"`,
      changed: (review) =>
        gateResult("review", false, reviewSummary(agent, "unavailable"), [CHANGED_DURING_REVIEW], review.checks),
      run: () => agentReview(context),
    };
  }
  if (command === null) return null;
  return {
    action: REVIEW_COMMAND_ACTION,
    changed: (review) => gateResult("review", false, CHANGED_DURING_REVIEW, [], review.checks),
    run: () => commandReview(command, context),
  };
}

async function approvalGate(kind: ReviewKind, context: GateContext, last: boolean): Promise<Reviewed> {
  const { record } = context.task;
  const recorded = record.approvals.filter((approval) => approval.stage === context.stage.name);
  const signed = await countedApprovals({ config: context.config, record, root: context.root }, recorded);
  const judge = (state: ReviewedState): GateResult => approvalResult(kind, context, { recorded, signed }, state);
  const result = judge(await currentState(context));
  return { recheck: result.ok && !last ? judge : null, result };
}

function currentState(context: GateContext): Promise<ReviewedState> {
  return reviewedState(context.root, context.stage, context.task.contract.id);
}

function sameState(left: ReviewedState, right: ReviewedState): boolean {
  return left.treeHash === right.treeHash && hashDifferences(left.artifactHashes, right.artifactHashes).length === 0;
}

function approvalResult(
  kind: ReviewKind,
  context: GateContext,
  stageApprovals: StageApprovals,
  state: ReviewedState,
): GateResult {
  const stage = context.stage.name;
  const { id } = context.task.contract;
  const approve = `a human runs 'ari approve ${id}'`;
  const { recorded, signed } = stageApprovals;
  if (signed?.length === 0) {
    const listed = `a person runs 'ari approve ${id}' with a key that ${ALLOWED_SIGNERS_PATH} lists`;
    return gateResult(kind, false, `stage ${stage} has no approval with a valid signature; ${listed}`);
  }
  const approvals = signed ?? recorded;
  if (approvals.length === 0) return gateResult(kind, false, `stage ${stage} has no approval; ${approve}`);
  const current = approvals.filter((approval) => sameState(approval, state));
  if (current.length > 0) return gateResult(kind, true, `stage ${stage} approved by ${approvers(current)}`);
  const stale = `the working tree changed after ${approvers(approvals)} approved stage ${stage}`;
  return gateResult(kind, false, `${stale}; ${approve} again`);
}

function approvers(approvals: readonly Approval[]): string {
  return [...new Set(approvals.map((approval) => approval.by))].join(", ");
}

function agentReview(context: GateContext): Promise<GateResult> {
  const { config, root, stage, task } = context;
  return agentReviewGate({ config, ledger: context.ledger ?? null, root, stage: stage.name, task });
}

async function commandReview(command: string, context: GateContext): Promise<GateResult> {
  const limit = reviewLimit(context.config, null);
  const spec = { name: "review", run: command, timeoutSeconds: limit.seconds };
  const trust = { config: context.config, root: context.root };
  const evidence = await runConfigSpecs(trust, REVIEW_COMMAND_ACTION, [spec], "pass", context.root);
  const failing = failingChecks(evidence);
  const summary = failing.length === 0 ? "the review command passed" : "the review command failed";
  const details = evidence.some((check) => check.timedOut) ? [...failing, reviewLimitDetail(limit)] : failing;
  return gateResult("review", failing.length === 0, summary, details, evidence);
}

async function commandGate(run: string, context: GateContext): Promise<GateResult> {
  const spec = { name: "command", run, timeoutSeconds: context.config.checkTimeoutSeconds };
  const trust = { config: context.config, root: context.root };
  const evidence = await runConfigSpecs(trust, "run a command gate of a project pack", [spec], "pass", context.root);
  const failing = failingChecks(evidence);
  const summary = failing.length === 0 ? `${run} passed` : `${run} failed`;
  return gateResult("command", failing.length === 0, summary, failing, evidence);
}

function requireBase(task: Task): string {
  if (task.record.base !== null) return task.record.base;
  throw new Error(`Task "${task.contract.id}" has no base commit; gates run only after 'ari task <id> --start'`);
}
