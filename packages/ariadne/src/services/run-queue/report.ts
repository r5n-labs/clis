import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { basename, join } from "node:path";
import { Exit, FAILURE_EXIT_CODE, writeFileAtomically } from "@r5n/cli-core";
import { stableStringify } from "../../domain/json";
import { withValidation } from "../../domain/validate";
import { compareTimestampIds, isTimestampId } from "../ledger-files";
import { PRIVATE_FILE_MODE } from "../run-ledger/turns";
import { stateHint } from "./lease-schema";
import { JSON_EXTENSION, type RunPaths, reportPath } from "./paths";
import { type ReportTask, type RunQueueReport, readReport } from "./report-schema";

export const KEPT_REPORTS = 20;
export const NO_REPORT = "NoRunReport";

export function writeReport(paths: RunPaths, report: RunQueueReport): void {
  mkdirSync(paths.reports, { recursive: true });
  writeFileAtomically(reportPath(paths, report.run), stableStringify(report), { mode: PRIVATE_FILE_MODE });
}

export function pruneReports(paths: RunPaths, live: string): void {
  const runs = reportRuns(paths.reports).filter((run) => run !== live);
  const surplus = runs.length - (KEPT_REPORTS - 1);
  for (const run of runs.slice(0, Math.max(0, surplus))) {
    rmSync(reportPath(paths, run), { force: true });
  }
}

export function reportRuns(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(JSON_EXTENSION))
    .map((name) => basename(name, JSON_EXTENSION))
    .filter(isTimestampId)
    .sort(compareTimestampIds);
}

export function newestReportFile(directory: string): string | null {
  const run = reportRuns(directory).at(-1);
  return run === undefined ? null : join(directory, `${run}${JSON_EXTENSION}`);
}

export function parseReportText(text: string, path: string): RunQueueReport {
  return withValidation(`run report ${path}`, stateHint(path), () => readReport(JSON.parse(text)));
}

export function newestReport(paths: RunPaths): RunQueueReport {
  const file = newestReportFile(paths.reports);
  if (file === null) {
    throw new Exit("No run report exists in this clone", "Run 'ari run --all' first", FAILURE_EXIT_CODE, {
      tag: NO_REPORT,
    });
  }
  const text = readFileSync(file, "utf8");
  try {
    return parseReportText(text, file);
  } catch (error) {
    if (error instanceof Exit) throw error;
    throw new Exit(`${file} is not valid JSON`, stateHint(file));
  }
}

export function tasksWaitingForPeople(report: Pick<RunQueueReport, "tasks">): ReportTask[] {
  return report.tasks.filter((task) => task.action !== null);
}

export function upsertTask(report: RunQueueReport, task: ReportTask): void {
  const index = report.tasks.findIndex((existing) => existing.id === task.id);
  if (index === -1) report.tasks.push(task);
  else report.tasks.splice(index, 1, task);
}
