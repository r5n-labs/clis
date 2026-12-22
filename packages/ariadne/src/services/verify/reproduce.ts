import { hashContract } from "../../domain/contract";
import { withoutLocalIds } from "../../domain/quote";
import { withPrivateRedaction } from "../../domain/record";
import type { CheckEvidence, Contract, GateKind, GateResult, Task } from "../../domain/types";
import {
  announcedProgress,
  type CheckRun,
  type CommandProgress,
  type CommandSpec,
  checkRun,
  describeCheck,
  runConfigSpecs,
  runSpecs,
  type StageExpectation,
} from "../evidence";
import type { CheckKind } from "../evidence-integrity";
import type { TrustContext } from "../trust/guard";
import type { TaskHistory } from "./authority";
import { checkoutChange, checkoutState, type Disturbance } from "./checkout";
import type { AttestedGate, GateOutcome, SharedRun, VerifyContext } from "./context";
import { lockedOutcome } from "./locks";
import { contractAt } from "./record-history";
import { type ScopeBasis, scopeOutcome } from "./scope";

type PlannedOutcome = { recorded: GateResult; settle: () => Promise<GateOutcome>; attested?: string };
export type SettledGate = PlannedOutcome & { runs: false };
export type RunningGate = PlannedOutcome & { runs: true; stage: string; starts: boolean };
export type PlannedGate = SettledGate | RunningGate;
export type StartingGate = RunningGate & { starts: true };
export type Runner = {
  kind: string;
  run: (spec: CommandSpec, expect: StageExpectation, progress: CommandProgress) => Promise<CheckEvidence[]>;
};
export type Guarded<T> = { value: T; changed: string | null };
export type RunStep = { task: string; gate: GateKind };

export const NOT_RERUN = "not re-run before the push; ari verify --base <ref> re-runs it";

const INVARIANT_NAME = /^invariants\[(\d+)\]$/;
const CONTRACT_RUNNER = "contract";
const CONFIG_RUNNER = "configuration";
const COMMAND_GATE_ACTION = "re-run a command gate of a project pack";
const LINE_BREAK = "\n";
const TAIL_MAX_BYTES = 8192;
const MAX_DROPPED_CONTINUATION_BYTES = 3;
const CUT_TAIL_BYTES = TAIL_MAX_BYTES - MAX_DROPPED_CONTINUATION_BYTES;
const CUT_LINE = "<line cut at the 8 KiB limit>";
const ESCAPE_CODE_POINT = 0x1b;
const BELL_CODE_POINT = 0x07;
const ESCAPE = String.fromCodePoint(ESCAPE_CODE_POINT);
const BELL = String.fromCodePoint(BELL_CODE_POINT);
const TERMINAL_SEQUENCES = new RegExp(
  `${ESCAPE}(?:\\[[0-?]*[ -/]*[@-~]|\\][^${BELL}${ESCAPE}]*(?:${BELL}|${ESCAPE}\\\\)?|[ -/]*[0-~])`,
  "g",
);
const redactOutput = withPrivateRedaction(withoutLocalIds);

export async function reproducedTask(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  contractText: string,
): Promise<Task> {
  const { authority, frozen } = history;
  const record = { ...task.record, base: frozen.base, lockHashes: { ...frozen.lockHashes } };
  const unchanged = hashContract(contractText) === frozen.contractHash;
  if (authority === null || unchanged) return { contract: task.contract, record };
  const stored = await contractAt(context.root, authority.commit, task.contract.id, context.config);
  return { contract: stored?.contract ?? { ...task.contract, checks: [], invariants: [] }, record };
}

export async function plannedGate(
  context: VerifyContext,
  history: TaskHistory,
  task: Task,
  recorded: GateResult,
  basis: ScopeBasis,
  stage: string,
): Promise<PlannedGate | null> {
  switch (recorded.gate) {
    case "checks":
    case "invariants": {
      const kind = recorded.gate;
      const { checks } = recorded;
      if (checks.length === 0) return null;
      const starts = checks.some((check) => contractCommand(task.contract, kind, check.name) !== null);
      return { recorded, runs: true, settle: () => rerun(context, task.contract, kind, checks), stage, starts };
    }
    case "locked":
      return settledGate(recorded, await lockedOutcome(context, history, task));
    case "scope":
      return settledGate(recorded, await scopeOutcome(context, history, task, basis));
    default:
      return null;
  }
}

export function runsNoCommand({ runs }: PlannedGate): boolean {
  return !runs;
}

export function startsCommand(gate: PlannedGate): gate is StartingGate {
  return gate.runs && gate.starts;
}

export function notRerun(gates: readonly StartingGate[]): AttestedGate[] {
  const entries = new Map<string, AttestedGate>();
  for (const { recorded, stage } of gates) {
    const key = JSON.stringify([recorded.gate, stage]);
    if (!entries.has(key)) entries.set(key, { gate: recorded.gate, reason: NOT_RERUN, stage });
  }
  return [...entries.values()];
}

export function settledGate(recorded: GateResult, outcome: GateOutcome): SettledGate {
  const planned: SettledGate = { recorded, runs: false, settle: async () => outcome };
  return outcome.attested === undefined ? planned : { ...planned, attested: outcome.attested };
}

export function configRunner(trust: TrustContext): Runner {
  return {
    kind: CONFIG_RUNNER,
    run: (spec, expect, progress) => runConfigSpecs(trust, COMMAND_GATE_ACTION, [spec], expect, trust.root, progress),
  };
}

export function gateProgress(context: VerifyContext, task: string, gate: GateKind): CommandProgress {
  return announcedProgress(`${task} ${gate}`, context.notify);
}

export function failingRuns(evidence: readonly CheckEvidence[]): CheckRun[] {
  return evidence
    .filter((check) => !check.ok)
    .map((check) => ({ ...checkRun(check), outputTail: publicTail(check.outputTail) }));
}

function publicTail(tail: string): string {
  const lines = tail.split(LINE_BREAK);
  const kept = Buffer.byteLength(tail) < CUT_TAIL_BYTES ? lines : [CUT_LINE, ...lines.slice(1)];
  return redactOutput(kept.join(LINE_BREAK)).split(LINE_BREAK).map(redactedAsShown).join(LINE_BREAK);
}

function redactedAsShown(line: string): string {
  const shown = line.replace(TERMINAL_SEQUENCES, "");
  if (shown === line) return line;
  const redacted = redactOutput(shown);
  return redacted === shown ? line : redacted;
}

export async function sharedRun(
  context: VerifyContext,
  step: RunStep,
  spec: CommandSpec,
  expect: StageExpectation,
  runner: Runner,
): Promise<SharedRun | null> {
  const key = JSON.stringify([runner.kind, spec.run, expect, spec.timeoutSeconds]);
  const known = context.results.get(key);
  if (known !== undefined) return known;
  if (context.checkout.disturbance !== null) return null;
  const progress = gateProgress(context, step.task, step.gate);
  const pending = guardedRun(context, step.task, spec.name, () =>
    runOne(context.root, spec, expect, runner, progress),
  ).then(({ changed, value }) => ({ changed, evidence: value }));
  context.results.set(key, pending);
  return pending;
}

export async function guardedRun<T>(
  context: VerifyContext,
  task: string,
  name: string,
  run: () => Promise<T>,
): Promise<Guarded<T>> {
  const { checkout, root } = context;
  const start = checkout.start ?? (await checkoutState(root));
  checkout.start = start;
  const value = await run();
  const changed = await checkoutChange(root, start);
  if (changed !== null) checkout.disturbance = { check: name, task };
  return { changed, value };
}

export function notRun(name: string, disturbance: Disturbance | null): string {
  const cause = disturbance === null ? "" : ` because ${disturbance.check} of ${disturbance.task} changed the checkout`;
  return `${name} did not run${cause}`;
}

export function changedCheckout(name: string, changed: string): string {
  return `${name} changed the checkout (${changed}); verify ran no command after it`;
}

async function rerun(
  context: VerifyContext,
  contract: Contract,
  kind: CheckKind,
  recorded: readonly CheckEvidence[],
): Promise<GateOutcome> {
  const details: string[] = [];
  const failing: CheckRun[] = [];
  let current = true;
  const runner = contractRunner(context.root);
  const step: RunStep = { gate: kind, task: contract.id };
  for (const check of recorded) {
    const run = contractCommand(contract, kind, check.name);
    if (run === null) continue;
    const timeoutSeconds =
      contract.checks.find((candidate) => candidate.name === check.name)?.timeoutSeconds ??
      context.config.checkTimeoutSeconds;
    const spec = { name: check.name, run, timeoutSeconds };
    const shared = await sharedRun(context, step, spec, check.expect, runner);
    if (shared === null) {
      current = false;
      details.push(notRun(check.name, context.checkout.disturbance));
      continue;
    }
    const now = { ...shared.evidence, name: check.name };
    current &&= now.ok;
    failing.push(...failingRuns([now]));
    if (shared.changed !== null) details.push(changedCheckout(check.name, shared.changed));
    if (now.ok === check.ok) continue;
    details.push(now.ok ? `${check.name} now meets its expectation (${check.expect})` : describeCheck(now));
  }
  return { current, details, failing };
}

function contractRunner(root: string): Runner {
  return { kind: CONTRACT_RUNNER, run: (spec, expect, progress) => runSpecs([spec], expect, root, progress) };
}

async function runOne(
  root: string,
  spec: CommandSpec,
  expect: StageExpectation,
  runner: Runner,
  progress: CommandProgress,
): Promise<CheckEvidence> {
  const [evidence] = await runner.run(spec, expect, progress);
  if (evidence === undefined) throw new Error(`Running ${spec.name} (${spec.run}) in ${root} recorded no evidence`);
  return evidence;
}

function contractCommand(contract: Contract, kind: CheckKind, name: string): string | null {
  if (kind === "checks") return contract.checks.find((check) => check.name === name)?.run ?? null;
  const index = INVARIANT_NAME.exec(name)?.[1];
  return index === undefined ? null : (contract.invariants[Number(index)] ?? null);
}
