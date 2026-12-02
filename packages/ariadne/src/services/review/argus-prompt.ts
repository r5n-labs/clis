import { ANSWERS_KEY } from "./argus-answers";
import { type ArgusCandidate, singleLine } from "./argus-report";

export type ArgusSection = { text: string; included: number; omitted: number };

const FIELD_LIMIT = 120;
const CONFIDENCE_DIGITS = 2;
const NEWLINE = "\n";

export const ARGUS_HEADING = "## Candidates from a decision model (not verified defects)";

const INTRODUCTION = [
  "A decision model answered review questions about the files that this change touches, and flagged the answers below.",
  "Each line is a lead, not a finding: the model can be wrong, and a file without a lead is not thereby clean.",
  "Check a lead against the code before you report it, and judge the change by the contract, as above.",
].join(NEWLINE);

const ANSWERING = [
  `Each lead has an ID in square brackets. You may answer a lead that you checked against the code, in the same JSON object, under an optional "${ANSWERS_KEY}" key:`,
  `"${ANSWERS_KEY}":[{"id":"<ID>","verdict":"confirmed","rationale":"<why, citing the code>"}]`,
  "A verdict is confirmed (a real problem), false_positive (not a problem), deferred (real, but fine to leave in this change) or uncertain (you cannot tell).",
  "Answer only the leads that you checked and leave the others out; a lead that you leave out stays unreviewed. These answers are stored with the decision model's candidates and never change your own verdict or findings.",
].join(NEWLINE);

export function argusSection(candidates: readonly ArgusCandidate[], maxBytes: number): ArgusSection | null {
  const answering = candidates.some((candidate) => candidate.id !== undefined);
  const introduction = answering ? `${INTRODUCTION}${NEWLINE}${ANSWERING}` : INTRODUCTION;
  const head = `${ARGUS_HEADING}${NEWLINE}${NEWLINE}${introduction}${NEWLINE}`;
  let lines: string[] = [];
  for (const candidate of candidates) {
    const next = [...lines, candidateLine(candidate)];
    const text = render(head, next, candidates.length - next.length, maxBytes);
    if (Buffer.byteLength(text) > maxBytes) break;
    lines = next;
  }
  if (lines.length === 0) return null;
  const omitted = candidates.length - lines.length;
  return { included: lines.length, omitted, text: render(head, lines, omitted, maxBytes) };
}

function render(head: string, lines: readonly string[], omitted: number, maxBytes: number): string {
  const notice = omitted === 0 ? [] : [omittedNotice(omitted, maxBytes)];
  return [head, ...lines, ...notice].join(NEWLINE);
}

function candidateLine(candidate: ArgusCandidate): string {
  const place = `${field(candidate.path)}:${candidate.line}`;
  const confidence = candidate.confidence.toFixed(CONFIDENCE_DIGITS);
  const tag = candidate.id === undefined ? "" : `[${candidate.id}] `;
  return `- ${tag}${place} ${field(candidate.target)}: question "${field(candidate.question)}", answer "${field(candidate.answer)}", confidence ${confidence}`;
}

function omittedNotice(omitted: number, maxBytes: number): string {
  return `(${omitted} more candidate${omitted === 1 ? "" : "s"} left out to stay within ${maxBytes} bytes)`;
}

function field(value: string): string {
  return singleLine(value.replaceAll('"', "'"), FIELD_LIMIT);
}
