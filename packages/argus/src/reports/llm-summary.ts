import { Exit } from "@r5n/cli-core";
import type { Report } from "./report-data";

type SummaryOptions = {
  candidates: Report["results"];
  batches: number;
  config: string;
  base?: string;
  includeVerified: boolean;
};

export function llmSummary(report: Report, options: SummaryOptions): string {
  const { candidates, batches } = options;
  const snapshotId = report.snapshotId;
  if (!snapshotId) throw new Exit("Save the review snapshot before summarising its batches");
  const counts = new Map<string, number>();
  for (const candidate of candidates) counts.set(candidate.question, (counts.get(candidate.question) ?? 0) + 1);
  const lines = [
    "Argus LLM review summary",
    `Snapshot: ${snapshotId}`,
    `${report.summary.checked} checked · ${report.summary.pending} pending · ${report.summary.blocked} blocked`,
    `${candidates.length} candidates · ${candidates.length ? batches : 0} batches`,
  ];
  if (!candidates.length)
    return [...lines, "No review candidates in this selection. Use --include-verified to revisit saved verdicts."].join(
      "\n",
    );
  for (const [question, count] of [...counts].sort(([a], [b]) => a.localeCompare(b)))
    lines.push(`${question}: ${count}`);
  const selection = [
    "--snapshot",
    snapshotId,
    "--config",
    options.config,
    ...(options.includeVerified ? ["--include-verified"] : []),
  ];
  const verdicts = report.verdictFile ?? "<verdicts.json>";
  return [
    ...lines,
    "",
    "Fetch one batch at a time from the saved snapshot (no rescan):",
    command(["argus", "report", "batch", "1", ...selection]),
    `Batch numbers: 1–${batches}. Each batch contains complete checks and their evidence.`,
    "",
    "Fetch the complete handoff:",
    command(["argus", "report", "export", ...selection]),
    "",
    `Fill in verdicts: ${verdicts}`,
    command([
      "argus",
      "verify",
      "--import",
      verdicts,
      "--config",
      options.config,
      ...(options.base === undefined ? [] : ["--base", options.base]),
    ]),
    "Batch numbers are fixed for this snapshot. Run argus report create again to capture source, configuration or verdict changes.",
  ].join("\n");
}

function command(parts: string[]): string {
  return parts.map(shellArgument).join(" ");
}

export function shellArgument(value: string): string {
  return /^[\w./:=-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}
