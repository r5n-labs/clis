import { fencedBlock, itemText, NESTED_MARGIN, oneLine, quoted } from "../domain/quote";
import type { FailedAttempt, GateResult } from "../domain/types";

export type FailureParts = { head: string; parts: string[] };

const DETAIL_LEAD = "detail";

export function failureParts(failure: FailedAttempt | null, commandOutput: boolean): FailureParts | null {
  if (failure === null) return null;
  const failing = failure.gates.filter((gate) => !gate.ok);
  const head = [`Stage ${oneLine(failure.stage)} at ${oneLine(failure.at)}:`, ...failing.map(summaryLine)].join("\n");
  const details = failing.filter((gate) => gate.details.length > 0).map(detailsPart);
  const tails = commandOutput ? failing.flatMap(tailParts) : [];
  return { head, parts: [...details, ...tails] };
}

export function detailLine(detail: string): string {
  return `  -${itemText(detail, DETAIL_LEAD, NESTED_MARGIN)}`;
}

export function summaryLine(gate: GateResult): string {
  return `- ${oneLine(gate.gate)}:${quoted(gate.summary)}`;
}

function detailsPart(gate: GateResult): string {
  return [`- ${oneLine(gate.gate)} details:`, ...gate.details.map(detailLine)].join("\n");
}

function tailParts(gate: GateResult): string[] {
  return gate.checks
    .filter((check) => !check.ok && check.outputTail.length > 0)
    .map((check) => `- ${oneLine(gate.gate)} ${oneLine(check.name)} output:${fencedBlock(check.outputTail)}`);
}
