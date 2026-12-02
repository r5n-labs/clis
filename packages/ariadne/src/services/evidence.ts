import type { CheckEvidence, CommandOutcome, GateKind, GateResult } from "../domain/types";
import { commandFailed, commandKilled, commandPassed, commandUnrunnable, runCommand } from "./runner";
import { requireTrustedConfig, type TrustContext } from "./trust/guard";

export type CommandSpec = { name: string; run: string; timeoutSeconds: number };

export type StageExpectation = CheckEvidence["expect"];

export function gateResult(
  gate: GateKind,
  ok: boolean,
  summary: string,
  details: readonly string[] = [],
  checks: readonly CheckEvidence[] = [],
): GateResult {
  return { checks: [...checks], details: [...details], gate, ok, summary };
}

export async function runSpecs(
  specs: readonly CommandSpec[],
  expect: StageExpectation,
  cwd: string,
): Promise<CheckEvidence[]> {
  const evidence: CheckEvidence[] = [];
  for (const spec of specs) {
    const outcome = await runCommand(spec.run, { cwd, timeoutSeconds: spec.timeoutSeconds });
    evidence.push(checkEvidence(spec.name, expect, outcome));
  }
  return evidence;
}

export async function runConfigSpecs(
  trust: TrustContext,
  action: string,
  specs: readonly CommandSpec[],
  expect: StageExpectation,
  cwd: string,
): Promise<CheckEvidence[]> {
  await requireTrustedConfig(trust, action);
  return runSpecs(specs, expect, cwd);
}

export function checkEvidence(name: string, expect: StageExpectation, outcome: CommandOutcome): CheckEvidence {
  const ok = expect === "pass" ? commandPassed(outcome) : commandFailed(outcome);
  return { ...outcome, expect, name, ok };
}

export function describeCheck(evidence: CheckEvidence): string {
  return `${evidence.name} should ${evidence.expect} but ${outcomeText(evidence)}`;
}

export function failingChecks(evidence: readonly CheckEvidence[]): string[] {
  return evidence.filter((check) => !check.ok).map(describeCheck);
}

export function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function outcomeText(outcome: CommandOutcome): string {
  if (outcome.timedOut) return `timed out after ${outcome.durationMs} ms`;
  if (commandUnrunnable(outcome)) return `could not run (exit code ${outcome.exitCode})`;
  if (!commandKilled(outcome)) return `exited with ${outcome.exitCode}`;
  return outcome.exitCode === null
    ? "was killed by a signal"
    : `was killed by a signal (exit code ${outcome.exitCode})`;
}
