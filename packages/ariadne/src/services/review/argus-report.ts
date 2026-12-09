import { array, boolean, nullable, number, object, optional, string } from "banditypes";
import { compareStrings } from "../../domain/compare";

export type ArgusCandidate = {
  reviewId: string;
  id?: string;
  path: string;
  line: number;
  target: string;
  question: string;
  answer: string;
  confidence: number;
};
export type ArgusCounts = { checked: number; pending: number; blocked: number };
export type ArgusSnapshot = { id: string; verdictFile: string };
export type ArgusReading =
  | {
      kind: "report";
      root: string;
      candidates: ArgusCandidate[];
      counts: ArgusCounts;
      snapshot: ArgusSnapshot | null;
      skipped: string[];
    }
  | { kind: "failure"; message: string }
  | { kind: "invalid" };

const FIRST_LINE = 1;
const MAX_FAILURE_CHARACTERS = 300;
const ELLIPSIS = "...";
const CONTROL_CHARACTERS = /\p{Cc}+/gu;

const answerSchema = object({ choice: string(), confidence: number() });
const resultSchema = object({
  evaluation: object({ answer: answerSchema }).or(nullable()),
  flagged: boolean(),
  line: number(),
  path: string(),
  question: string(),
  reviewId: string(),
  status: string(),
  target: string(),
});
const skippedSchema = array(object({ path: string(), reason: string() }));
const reportSchema = object({
  results: array(resultSchema),
  root: string(),
  skipped: skippedSchema.or(optional()),
  snapshotId: string().or(nullable()).or(optional()),
  verdictFile: string().or(nullable()).or(optional()),
});
const failureSchema = object({ error: object({ message: string() }) });

export function readArgusOutput(stdout: string, changed: ReadonlySet<string>): ArgusReading {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch {
    return { kind: "invalid" };
  }
  const report = attempt(() => reportSchema(value));
  if (report !== null) return reading(report, changed);
  const failure = attempt(() => failureSchema(value));
  if (failure === null) return { kind: "invalid" };
  return { kind: "failure", message: singleLine(failure.error.message, MAX_FAILURE_CHARACTERS) };
}

function reading(report: ReturnType<typeof reportSchema>, changed: ReadonlySet<string>): ArgusReading {
  const inChange = report.results.filter((result) => changed.has(result.path));
  const candidates = inChange.flatMap((result) => {
    const answer = result.evaluation?.answer;
    if (result.status !== "checked" || !result.flagged || answer === undefined) return [];
    if (!Number.isInteger(result.line) || result.line < FIRST_LINE) return [];
    const { line, path, question, reviewId, target } = result;
    return [{ answer: answer.choice, confidence: answer.confidence, line, path, question, reviewId, target }];
  });
  const count = (status: string): number => inChange.filter((result) => result.status === status).length;
  return {
    candidates: candidates.sort(byConfidence),
    counts: { blocked: count("blocked"), checked: count("checked"), pending: count("pending") },
    kind: "report",
    root: report.root,
    skipped: [...new Set((report.skipped ?? []).map((file) => file.path).filter((path) => changed.has(path)))].sort(
      compareStrings,
    ),
    snapshot: snapshotOf(report),
  };
}

function snapshotOf(report: ReturnType<typeof reportSchema>): ArgusSnapshot | null {
  const { snapshotId, verdictFile } = report;
  return typeof snapshotId === "string" && typeof verdictFile === "string" ? { id: snapshotId, verdictFile } : null;
}

function byConfidence(left: ArgusCandidate, right: ArgusCandidate): number {
  return (
    right.confidence - left.confidence ||
    compareStrings(left.path, right.path) ||
    left.line - right.line ||
    compareStrings(left.question, right.question)
  );
}

export function singleLine(text: string, limit: number): string {
  const flat = text.replace(CONTROL_CHARACTERS, " ").trim();
  return flat.length > limit ? `${flat.slice(0, limit - ELLIPSIS.length)}${ELLIPSIS}` : flat;
}

function attempt<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}
