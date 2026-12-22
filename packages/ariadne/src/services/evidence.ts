import type { CheckEvidence, CommandOutcome, GateKind, GateResult } from "../domain/types";
import { commandFailed, commandKilled, commandPassed, commandUnrunnable, runCommand } from "./runner";
import { requireTrustedConfig, type TrustContext } from "./trust/guard";

export type CommandSpec = { name: string; run: string; timeoutSeconds: number };

export type StageExpectation = CheckEvidence["expect"];

export type CheckRun = {
  name: string;
  command: string;
  expect: StageExpectation;
  ok: boolean;
  exitCode: number | null;
  timedOut: boolean;
  outputTail: string;
};

export type CommandProgress = { started: (spec: CommandSpec) => void; finished: (evidence: CheckEvidence) => void };

export type Notify = (message: string) => void;

export const QUIET_PROGRESS: CommandProgress = { finished: () => {}, started: () => {} };

const MS_PER_SECOND = 1000;
const SECOND_DECIMALS = 1;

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
  progress: CommandProgress = QUIET_PROGRESS,
): Promise<CheckEvidence[]> {
  const evidence: CheckEvidence[] = [];
  for (const spec of specs) {
    progress.started(spec);
    const outcome = await runCommand(spec.run, { cwd, timeoutSeconds: spec.timeoutSeconds });
    const checked = checkEvidence(spec.name, expect, outcome);
    progress.finished(checked);
    evidence.push(checked);
  }
  return evidence;
}

export async function runConfigSpecs(
  trust: TrustContext,
  action: string,
  specs: readonly CommandSpec[],
  expect: StageExpectation,
  cwd: string,
  progress: CommandProgress = QUIET_PROGRESS,
): Promise<CheckEvidence[]> {
  await requireTrustedConfig(trust, action);
  return runSpecs(specs, expect, cwd, progress);
}

export function announcedProgress(label: string, notify: Notify | undefined): CommandProgress {
  if (notify === undefined) return QUIET_PROGRESS;
  return {
    finished: (evidence) => {
      if (evidence.ok) return;
      const duration = evidence.timedOut
        ? ""
        : ` after ${(evidence.durationMs / MS_PER_SECOND).toFixed(SECOND_DECIMALS)} s`;
      notify(`${label}: ${describeCheck(evidence)}${duration}`);
    },
    started: (spec) => notify(`${label}: ${spec.name} started (timeout ${spec.timeoutSeconds} s): ${spec.run}`),
  };
}

export function checkRun(evidence: CheckEvidence): CheckRun {
  return {
    command: evidence.command,
    exitCode: evidence.exitCode,
    expect: evidence.expect,
    name: evidence.name,
    ok: evidence.ok,
    outputTail: evidence.outputTail,
    timedOut: evidence.timedOut,
  };
}

function checkEvidence(name: string, expect: StageExpectation, outcome: CommandOutcome): CheckEvidence {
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
