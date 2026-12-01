import { statSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { criteriaProblems } from "../domain/contract";
import { matchesAny } from "../domain/glob";
import type {
  AriConfig,
  CheckExpectation,
  CheckSelection,
  CheckSpec,
  Contract,
  Gate,
  GateResult,
  Pack,
  Stage,
  Task,
} from "../domain/types";
import { type CommandSpec, failingChecks, gateResult, plural, runSpecs, type StageExpectation } from "./evidence";
import { evaluateRegression } from "./regression";
import { changedFilesSince, fileHashes } from "./repo";
import { isAriPath, outsideAri } from "./store";

export type StageInput = { root: string; task: Task; pack: Pack; config: AriConfig };

type GateContext = StageInput & { stage: Stage; changedFiles: () => Promise<string[]> };

const TASK_ID_PLACEHOLDER = "{id}";

export async function evaluateStage(input: StageInput): Promise<GateResult[]> {
  const stage = currentStage(input.task, input.pack);
  const changedFiles = (): Promise<string[]> => changedFilesSince(input.root, requireBase(input.task));
  const context: GateContext = { ...input, changedFiles, stage };
  const results: GateResult[] = [];
  for (const gate of stage.gates) results.push(await evaluateGate(gate, context));
  return results;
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
      return artifactGate(gate.path, gate.minBytes, context);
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

function selectChecks(contract: Contract, select: CheckSelection): CheckSpec[] {
  switch (select) {
    case "all":
      return contract.checks;
    case "criteria": {
      const bound = new Set(contract.criteria.flatMap((criterion) => criterion.checks));
      return contract.checks.filter((check) => bound.has(check.name));
    }
    case "expect:pass":
      return checksExpecting(contract, "pass");
    case "expect:fail":
      return checksExpecting(contract, "fail");
    case "expect:regression":
      return checksExpecting(contract, "regression");
  }
}

function checksExpecting(contract: Contract, expectation: CheckExpectation): CheckSpec[] {
  return contract.checks.filter((check) => check.expect === expectation);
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

function artifactGate(path: string, minBytes: number, context: GateContext): GateResult {
  const relative = path.replaceAll(TASK_ID_PLACEHOLDER, context.task.contract.id);
  const stats = statSync(join(context.root, relative), { throwIfNoEntry: false });
  if (!stats?.isFile()) return gateResult("artifact", false, `${relative} does not exist`);
  const ok = stats.size >= minBytes;
  const summary = ok
    ? `${relative} has ${stats.size} bytes`
    : `${relative} has ${stats.size} bytes; it needs at least ${minBytes}`;
  return gateResult("artifact", ok, summary);
}

function approvalGate(kind: "approval" | "review", context: GateContext): GateResult {
  const approvals = context.task.record.approvals.filter((approval) => approval.stage === context.stage.name);
  if (approvals.length === 0) {
    const hint = `a human runs 'ari approve ${context.task.contract.id}'`;
    return gateResult(kind, false, `stage ${context.stage.name} has no approval; ${hint}`);
  }
  const names = [...new Set(approvals.map((approval) => approval.by))].join(", ");
  return gateResult(kind, true, `stage ${context.stage.name} approved by ${names}`);
}

async function reviewGate(context: GateContext): Promise<GateResult> {
  const command = context.config.review.command;
  if (command === null) return approvalGate("review", context);
  const spec = { name: "review", run: command, timeoutSeconds: context.config.checkTimeoutSeconds };
  const evidence = await runSpecs([spec], "pass", context.root);
  const failing = failingChecks(evidence);
  const summary = failing.length === 0 ? "the review command passed" : "the review command failed";
  return gateResult("review", failing.length === 0, summary, failing, evidence);
}

async function commandGate(run: string, context: GateContext): Promise<GateResult> {
  const spec = { name: "command", run, timeoutSeconds: context.config.checkTimeoutSeconds };
  const evidence = await runSpecs([spec], "pass", context.root);
  const failing = failingChecks(evidence);
  const summary = failing.length === 0 ? `${run} passed` : `${run} failed`;
  return gateResult("command", failing.length === 0, summary, failing, evidence);
}

function requireBase(task: Task): string {
  if (task.record.base !== null) return task.record.base;
  throw new Error(`Task "${task.contract.id}" has no base commit; gates run only after 'ari start'`);
}
