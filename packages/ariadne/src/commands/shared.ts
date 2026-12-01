import { UsageError } from "@r5n/cli-core";
import type { GateResult } from "../domain/types";
import { repositoryRoot } from "../services/repo";

const TAIL_INDENT = "      ";

export async function projectRoot(): Promise<string> {
  return repositoryRoot(process.cwd());
}

export function commaList(value: string | undefined): string[] {
  if (value === undefined) return [];
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function requireText(value: string | undefined, flag: string, example: string): string {
  if (value !== undefined && value.trim().length > 0) return value;
  throw new UsageError(`${flag} is required`, `Run ${example}`);
}

export function optionalText(value: string | undefined, flag: string): string | undefined {
  if (value === undefined || value.trim().length > 0) return value;
  throw new UsageError(`${flag} must not be empty`, `Leave ${flag} out, or give it a value`);
}

export function renderGates(gates: readonly GateResult[]): string {
  return gates.flatMap((gate) => gateLines(gate)).join("\n");
}

function gateLines(gate: GateResult): string[] {
  const head = `${gate.ok ? "pass" : "FAIL"} ${gate.gate}: ${gate.summary}`;
  if (gate.ok) return [head];
  const details = gate.details.map((detail) => `    - ${detail}`);
  const tails = gate.checks
    .filter((check) => !check.ok && check.outputTail.length > 0)
    .flatMap((check) => [
      `    ${check.name} (${check.command}) output:`,
      ...check.outputTail
        .trimEnd()
        .split("\n")
        .map((line) => `${TAIL_INDENT}${line}`),
    ]);
  return [head, ...details, ...tails];
}
