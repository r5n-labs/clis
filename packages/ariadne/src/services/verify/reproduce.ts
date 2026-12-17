import { hashContract } from "../../domain/contract";
import type { CheckEvidence, Contract, GateResult, Task } from "../../domain/types";
import { type CommandSpec, describeCheck, runSpecs, type StageExpectation } from "../evidence";
import { type CheckKind, isCheckKind } from "../evidence-integrity";
import type { TaskHistory } from "./authority";
import { checkoutChange, checkoutState, type Disturbance } from "./checkout";
import type { GateOutcome, SharedRun, VerifyContext } from "./context";
import { lockedOutcome } from "./locks";
import { contractAt } from "./record-history";
import { scopeOutcome } from "./scope";

export type PlannedGate = { recorded: GateResult; settle: () => Promise<GateOutcome> };

const INVARIANT_NAME = /^invariants\[(\d+)\]$/;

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
  otherFinishes: readonly string[],
): Promise<PlannedGate | null> {
  switch (recorded.gate) {
    case "checks":
    case "invariants": {
      const kind = recorded.gate;
      const { checks } = recorded;
      return checks.length === 0 ? null : { recorded, settle: () => rerun(context, task.contract, kind, checks) };
    }
    case "locked":
      return settled(recorded, await lockedOutcome(context, history, task));
    case "scope":
      return settled(recorded, await scopeOutcome(context, history, task, otherFinishes));
    default:
      return null;
  }
}

export function runsNoCommand({ recorded }: PlannedGate): boolean {
  return !isCheckKind(recorded.gate);
}

function settled(recorded: GateResult, outcome: GateOutcome): PlannedGate {
  return { recorded, settle: async () => outcome };
}

async function rerun(
  context: VerifyContext,
  contract: Contract,
  kind: CheckKind,
  recorded: readonly CheckEvidence[],
): Promise<GateOutcome> {
  const details: string[] = [];
  let current = true;
  for (const check of recorded) {
    const run = contractCommand(contract, kind, check.name);
    if (run === null) continue;
    const timeoutSeconds =
      contract.checks.find((candidate) => candidate.name === check.name)?.timeoutSeconds ??
      context.config.checkTimeoutSeconds;
    const shared = await sharedRun(context, contract.id, { name: check.name, run, timeoutSeconds }, check.expect);
    if (shared === null) {
      current = false;
      details.push(notRun(check.name, context.checkout.disturbance));
      continue;
    }
    const now = { ...shared.evidence, name: check.name };
    current &&= now.ok;
    if (shared.changed !== null) {
      details.push(`${check.name} changed the checkout (${shared.changed}); verify ran no command after it`);
    }
    if (now.ok === check.ok) continue;
    details.push(now.ok ? `${check.name} now meets its expectation (${check.expect})` : describeCheck(now));
  }
  return { current, details };
}

async function sharedRun(
  context: VerifyContext,
  task: string,
  spec: CommandSpec,
  expect: StageExpectation,
): Promise<SharedRun | null> {
  const key = JSON.stringify([spec.run, expect, spec.timeoutSeconds]);
  const known = context.results.get(key);
  if (known !== undefined) return known;
  if (context.checkout.disturbance !== null) return null;
  const pending = guardedRun(context, task, spec, expect);
  context.results.set(key, pending);
  return pending;
}

async function guardedRun(
  context: VerifyContext,
  task: string,
  spec: CommandSpec,
  expect: StageExpectation,
): Promise<SharedRun> {
  const { checkout, root } = context;
  const start = checkout.start ?? (await checkoutState(root));
  checkout.start = start;
  const evidence = await runOne(root, spec, expect);
  const changed = await checkoutChange(root, start);
  if (changed !== null) checkout.disturbance = { check: spec.name, task };
  return { changed, evidence };
}

function notRun(name: string, disturbance: Disturbance | null): string {
  const cause = disturbance === null ? "" : ` because ${disturbance.check} of ${disturbance.task} changed the checkout`;
  return `${name} did not run${cause}`;
}

async function runOne(root: string, spec: CommandSpec, expect: StageExpectation): Promise<CheckEvidence> {
  const [evidence] = await runSpecs([spec], expect, root);
  if (evidence === undefined) throw new Error(`Running ${spec.name} (${spec.run}) in ${root} recorded no evidence`);
  return evidence;
}

function contractCommand(contract: Contract, kind: CheckKind, name: string): string | null {
  if (kind === "checks") return contract.checks.find((check) => check.name === name)?.run ?? null;
  const index = INVARIANT_NAME.exec(name)?.[1];
  return index === undefined ? null : (contract.invariants[Number(index)] ?? null);
}
