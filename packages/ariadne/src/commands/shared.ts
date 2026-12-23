import { Exit, FAILURE_EXIT_CODE, UsageError } from "@r5n/cli-core";
import { isModelName, MODEL_NAME_HINT, modelNameProblem } from "../domain/model-name";
import type { GateResult } from "../domain/types";
import { repositoryRoot } from "../services/repo";
import { insideRun, RUN_VARIABLE } from "../services/run-marker";

const TAIL_INDENT = "      ";

export const SUPERSEDE_IN_RUN_HINT =
  "Leave the old entry active and record the correction with 'ari note --global', naming it; outside the run, link them with 'ari memory <old> --archive --superseded-by <new>'";

export function warned<T extends { warnings?: string[] }>(result: T): T {
  for (const warning of result.warnings ?? []) process.stderr.write(`${warning}\n`);
  return result;
}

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

export function optionalText(value: string | undefined, flag: string): string | undefined {
  if (value === undefined || value.trim().length > 0) return value;
  throw new UsageError(`${flag} must not be empty`, `Leave ${flag} out, or give it a value`);
}

export function modelOption(value: string | undefined, flag: string): string | undefined {
  const model = optionalText(value, flag);
  if (model === undefined || isModelName(model)) return model;
  throw new UsageError(modelNameProblem(flag), MODEL_NAME_HINT);
}

export function requireOutsideRun(
  action: string,
  hint = `A person runs '${action}' outside the agent's session`,
): void {
  if (!insideRun()) return;
  throw new Exit(
    `'${action}' refuses to run inside an unattended 'ari run' (${RUN_VARIABLE} is set)`,
    hint,
    FAILURE_EXIT_CODE,
    { tag: "InsideRun" },
  );
}

export function requireTerminal(command: string, verb: string, gerund: string): void {
  if (process.stdin.isTTY === true && process.stdout.isTTY === true) return;
  throw new Exit(
    `'${command}' changes files in your home directory, so it ${verb}s only from a terminal: stdin and stdout must both be terminals`,
    `Run '${command}' in a terminal; add --dry-run to see the plan without ${gerund}`,
    FAILURE_EXIT_CODE,
    { tag: "UserScopeNeedsTerminal" },
  );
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
