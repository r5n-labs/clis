import { reviewCandidates } from "./llm";
import type { Report } from "./report-data";
import { shellCommand } from "./shell";

function summaryLines(report: Report): string[] {
  const { summary } = report;
  return [
    `${summary.files} files · ${summary.targets} targets · ${summary.questions} checks`,
    `${summary.checked} checked · ${summary.pending} pending · ${summary.blocked} blocked · ${summary.requests} requests needed · ${summary.flagged} flagged`,
    ...skippedLines(report),
  ];
}

export function skippedLines(report: Pick<Report, "skipped">): string[] {
  const count = report.skipped.length;
  if (!count) return [];
  return [
    `Skipped ${count} ${count === 1 ? "file" : "files"} that Argus cannot parse; fix the syntax or add the file to exclude:`,
    ...report.skipped.map(({ path, reason }) => `  ${path}: ${reason}`),
  ];
}

export function runSummary(report: Report, options: { config: string; path: string; base?: string }): string {
  const command = [
    "argus",
    "report",
    "create",
    "--config",
    options.config,
    ...(options.base ? ["--base", options.base] : []),
  ];
  return [
    ...summaryLines(report),
    `${reviewCandidates(report).length} review candidates (unchanged settled verdicts excluded)`,
    `Report: ${options.path}`,
    `Review queue: ${shellCommand(command)}`,
  ].join("\n");
}

export function terminalReport(report: Report, details = true): string {
  const lines = summaryLines(report);
  if (details)
    for (const item of report.results.filter((item) => item.flagged))
      lines.push(
        `${item.path}:${item.line}  ${item.target}  ${item.question}: ${item.evaluation?.answer.choice} (confidence ${item.evaluation?.answer.confidence})`,
      );
  for (const item of report.results.filter((item) => item.status === "blocked"))
    lines.push(`${item.path}:${item.line}  ${item.question}: ${item.reason}`);
  return lines.join("\n");
}
