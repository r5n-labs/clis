import {
  childPath,
  readEnum,
  readList,
  readNonEmptyString,
  readObject,
  readPositiveInteger,
  type UnknownRecord,
  ValidationError,
} from "../../domain/validate";

export type ReviewSeverity = "critical" | "major" | "minor" | "info";
export type ReviewFinding = { severity: ReviewSeverity; file: string | null; line: number | null; summary: string };
export type VerdictName = (typeof VERDICTS)[number];
export type ReviewVerdict = { verdict: VerdictName; findings: ReviewFinding[]; question: string | null };
export type ParsedVerdict = ({ verdict: ReviewVerdict; problem: null } | { verdict: null; problem: string }) & {
  extras: Record<string, unknown>;
};

export const REVIEW_SEVERITIES: readonly ReviewSeverity[] = ["critical", "major", "minor", "info"];
const BLOCKING_SEVERITIES: readonly ReviewSeverity[] = ["critical", "major"];

const VERDICTS = ["pass", "fail", "escalate"] as const;
const ESCALATE = "escalate";
const VERDICT_KEYS = ["verdict", "findings", "question"];
const FINDING_KEYS = ["severity", "file", "line", "summary"];
const FENCED = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/;

export function parseVerdict(output: string, extraKeys: readonly string[] = []): ParsedVerdict {
  const text = output.trim();
  if (text.length === 0) return { extras: {}, problem: "the review agent printed nothing", verdict: null };
  const body = FENCED.exec(text)?.[1] ?? text;
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return { extras: {}, problem: "the review agent's answer is not one JSON object", verdict: null };
  }
  try {
    const raw = readObject(value, "verdict object", [...VERDICT_KEYS, ...extraKeys]);
    const extras = Object.fromEntries(extraKeys.filter((key) => key in raw).map((key) => [key, raw[key]]));
    return { extras, problem: null, verdict: readVerdict(raw) };
  } catch (error) {
    if (error instanceof ValidationError)
      return { extras: {}, problem: `the review agent's answer: ${error.message}`, verdict: null };
    throw error;
  }
}

export function blockingFindings(verdict: ReviewVerdict): ReviewFinding[] {
  return verdict.findings.filter((finding) => BLOCKING_SEVERITIES.includes(finding.severity));
}

export function describeFinding(finding: ReviewFinding): string {
  const place = finding.file === null ? "" : ` ${finding.file}${finding.line === null ? "" : `:${finding.line}`}`;
  return `${finding.severity}${place}: ${finding.summary}`;
}

function readVerdict(raw: UnknownRecord): ReviewVerdict {
  const verdict = readEnum(VERDICTS, raw.verdict, "verdict");
  const findings = readList(raw.findings, "findings", readFinding);
  if (verdict !== ESCALATE) {
    if (raw.question !== undefined) throw new ValidationError("question is only allowed with the verdict escalate");
    return { findings, question: null, verdict };
  }
  if (raw.question === undefined) throw new ValidationError("question is required with the verdict escalate");
  return { findings, question: readNonEmptyString(raw.question, "question").trim(), verdict };
}

function readFinding(value: unknown, path: string): ReviewFinding {
  const raw = readObject(value, path, FINDING_KEYS);
  for (const key of FINDING_KEYS) {
    if (!(key in raw)) throw new ValidationError(`${childPath(path, key)} is required`);
  }
  return {
    file: raw.file === null ? null : readNonEmptyString(raw.file, childPath(path, "file")),
    line: raw.line === null ? null : readPositiveInteger(raw.line, childPath(path, "line")),
    severity: readEnum(REVIEW_SEVERITIES, raw.severity, childPath(path, "severity")),
    summary: readNonEmptyString(raw.summary, childPath(path, "summary")),
  };
}
