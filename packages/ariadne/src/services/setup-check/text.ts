import type { SetupFinding } from "./types";

export type SetupNotice = { text: string; key: string };

const DOCTOR = "ari doctor";

export function setupLine(findings: readonly SetupFinding[]): string | null {
  const [first] = findings;
  if (first === undefined) return null;
  const more = findings.length > 1 ? ` (${findings.length - 1} more: '${DOCTOR}')` : "";
  return `Setup: ${first.problem}; ask the person to run '${first.command}'${more}.`;
}

export function setupNotice(findings: readonly SetupFinding[], root: string): SetupNotice | null {
  const [first] = findings;
  if (first === undefined) return null;
  const more = findings.length > 1 ? ` (${findings.length - 1} more: run '${DOCTOR}')` : "";
  const text = `ari: ${first.problem}. Run '${first.command}'${more}.`;
  return { key: first.scope === "project" ? `${root}\n${text}` : text, text };
}
