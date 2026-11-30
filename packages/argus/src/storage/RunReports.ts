import { readdirSync, unlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { writeJson } from "./EvaluationStore";

const RUN_REPORT_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}\.\d{3}Z\.json$/;

export type SavedRunReport = { path: string; pruned: string[]; failures: string[] };

export function runReportPath(stateDir: string, now = new Date()): string {
  return join(stateDir, "reports", `${now.toISOString().replaceAll(":", "-")}.json`);
}

export function saveRunReport(path: string, report: unknown, keep: number): SavedRunReport {
  writeJson(path, report, "compact");
  const directory = dirname(path);
  const older = readdirSync(directory)
    .filter((name) => RUN_REPORT_NAME.test(name) && join(directory, name) !== path)
    .sort();
  const expired = older.slice(0, Math.max(0, older.length - (keep - 1))).map((name) => join(directory, name));
  const pruned: string[] = [];
  const failures: string[] = [];
  for (const old of expired) {
    try {
      unlinkSync(old);
      pruned.push(old);
    } catch (error) {
      failures.push(`${old}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return { path, pruned, failures };
}
