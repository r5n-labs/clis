import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { criteriaProblems, selectChecks } from "../domain/contract";
import { designReport } from "../domain/design";
import { matchesAny } from "../domain/glob";
import { sha256Hex } from "../domain/hash";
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
import { changedAriFileProblems, committableFileMessages, type LocalTier, readLocalTier } from "./privacy-guard";
import { evaluateRegression } from "./regression";
import { changedFilesSince, fileHashes, treeHash } from "./repo";
import { agentReviewGate } from "./review/run";
import type { Ledger } from "./run-ledger/ledger";
import { contractFile, isAriPath, outsideAri } from "./store";

export type ArtifactGate = Extract<Gate, { kind: "artifact" }>;
export type StageInput = { root: string; task: Task; pack: Pack; config: AriConfig; ledger?: Ledger | null };

type GateContext = StageInput & { stage: Stage; changedFiles: () => Promise<string[]> };
type ReviewKind = Extract<Gate["kind"], "approval" | "review">;
type Recheck = { index: number; result: () => Promise<GateResult> };

const TASK_ID_PLACEHOLDER = "{id}";
const OUTSIDE_APPROVAL = [".ari/tasks/**", ".ari/knowledge/**"];
const PRIVACY_GATES: readonly Gate["kind"][] = ["scope", "artifact"];

export async function evaluateStage(input: StageInput): Promise<GateResult[]> {
  const stage = currentStage(input.task, input.pack);
  const changedFiles = (): Promise<string[]> => changedFilesSince(input.root, requireBase(input.task));
  const context: GateContext = { ...input, changedFiles, stage };
  const results: GateResult[] = [];
  const rechecks: Recheck[] = [];
  for (const [index, gate] of stage.gates.entries()) {
    const result = await evaluateGate(gate, context);
    results.push(result);
    if (result.ok && isReview(gate) && index < stage.gates.length - 1) {
      rechecks.push({ index, result: await recheckOf(gate.kind, result, context) });
    }
  }
  for (const recheck of rechecks) results[recheck.index] = await recheck.result();
  return withAriFileProblems(results, context);
}

async function withAriFileProblems(results: GateResult[], context: GateContext): Promise<GateResult[]> {
  const { root, stage, task } = context;
  const except = stage.gates.flatMap((gate) =>
    gate.kind === "artifact" && isStructured(gate) ? [artifactFile(gate.path, task.contract.id)] : [],
  );
  const found = await changedAriFileProblems(root, requireBase(task), await context.changedFiles(), except);
  if (found.problems.length === 0) return results;
  const carrier = PRIVACY_GATES.map((kind) => results.findIndex((result) => result.gate === kind)).find(
    (index) => index >= 0,
  );
  const index = carrier ?? 0;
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

function heldText(files: number, what: string): string | null {
  return files === 0
    ? null
    : `${files} changed .ari or instruction ${plural(files, "file holds", "files hold")} ${what}`;
}

function isStructured(gate: ArtifactGate): boolean {
  return gate.sections !== undefined || gate.traceable === true;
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

async function evaluateGate(gate: Gate, context: GateContext): Promise<GateResult> {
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
      return artifactGate(
        gate,
        context,
        isStructured(gate) ? await readLocalTier(context.root, requireBase(context.task)) : null,
      );
    case "approval":
      return approvalGate("approval", context);
    case "review":
      return reviewGate(context);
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
  const changed = outsideAri(await context.changedFiles());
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

function artifactGate(gate: ArtifactGate, context: GateContext, tier: LocalTier | null): GateResult {
  const { contract } = context.task;
  const relative = artifactFile(gate.path, contract.id);
  const file = join(context.root, relative);
  const stats = targetAt(file);
  if (!stats?.isFile()) {
    const sections =
      gate.sections === undefined ? [] : [`Write ${relative} with the sections: ${gate.sections.join(", ")}`];
    return gateResult("artifact", false, `${relative} does not exist`, sections);
  }
  const size = `${relative} has ${stats.size} bytes`;
  const short = stats.size < gate.minBytes ? `${size}; it needs at least ${gate.minBytes}` : null;
  if (tier === null) return gateResult("artifact", short === null, short ?? size);
  const text = readFileSync(file, "utf8");
  const report = designReport({
    contractPath: contractFile(contract.id),
    criteria: contract.criteria.map((criterion) => criterion.id),
    path: relative,
    requirements: { sections: gate.sections ?? [], traceable: gate.traceable === true },
    text,
  });
  const found = [...report.problems, ...committableFileMessages(relative, text, tier)];
  const problems = short === null ? found : [short, ...found];
  if (problems.length > 0) {
    return gateResult(
      "artifact",
      false,
      `${relative} has ${problems.length} ${plural(problems.length, "problem", "problems")}`,
      problems,
    );
  }
  const filled = `${report.filled} required ${plural(report.filled, "section", "sections")} filled`;
  const traced =
    gate.traceable === true ? `, ${report.traced} ${plural(report.traced, "criterion", "criteria")} traced` : "";
  return gateResult("artifact", true, `${size}, ${filled}${traced}`);
}

export function artifactFile(path: string, id: string): string {
  return path.replaceAll(TASK_ID_PLACEHOLDER, id);
}

function isReview(gate: Gate): gate is Gate & { kind: ReviewKind } {
  return gate.kind === "approval" || gate.kind === "review";
}

async function recheckOf(kind: ReviewKind, passed: GateResult, context: GateContext): Promise<Recheck["result"]> {
  const { agent, command } = context.config.review;
  if (kind === "approval" || (command === null && agent === undefined)) return () => approvalGate(kind, context);
  const reviewed = await currentState(context);
  return async () => {
    if (sameState(reviewed, await currentState(context))) return passed;
    const summary = "the working tree changed while the gates after the review ran";
    return gateResult(kind, false, summary, [], passed.checks);
  };
}

function currentState(context: GateContext): Promise<ReviewedState> {
  return reviewedState(context.root, context.stage, context.task.contract.id);
}

function sameState(left: ReviewedState, right: ReviewedState): boolean {
  return left.treeHash === right.treeHash && hashDifferences(left.artifactHashes, right.artifactHashes).length === 0;
}

async function approvalGate(kind: ReviewKind, context: GateContext): Promise<GateResult> {
  const stage = context.stage.name;
  const approve = `a human runs 'ari approve ${context.task.contract.id}'`;
  const approvals = context.task.record.approvals.filter((approval) => approval.stage === stage);
  if (approvals.length === 0) return gateResult(kind, false, `stage ${stage} has no approval; ${approve}`);
  const state = await currentState(context);
  const current = approvals.filter((approval) => sameState(approval, state));
  if (current.length > 0) return gateResult(kind, true, `stage ${stage} approved by ${approvers(current)}`);
  const stale = `the working tree changed after ${approvers(approvals)} approved stage ${stage}`;
  return gateResult(kind, false, `${stale}; ${approve} again`);
}

function approvers(approvals: readonly Approval[]): string {
  return [...new Set(approvals.map((approval) => approval.by))].join(", ");
}

async function reviewGate(context: GateContext): Promise<GateResult> {
  const { agent, command } = context.config.review;
  if (agent !== undefined) {
    const { config, root, stage, task } = context;
    return agentReviewGate({ config, ledger: context.ledger ?? null, root, stage: stage.name, task });
  }
  if (command === null) return approvalGate("review", context);
  const spec = { name: "review", run: command, timeoutSeconds: context.config.checkTimeoutSeconds };
  const trust = { config: context.config, root: context.root };
  const evidence = await runConfigSpecs(trust, "run review.command", [spec], "pass", context.root);
  const failing = failingChecks(evidence);
  const summary = failing.length === 0 ? "the review command passed" : "the review command failed";
  return gateResult("review", failing.length === 0, summary, failing, evidence);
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
