import type { RecoveredKind, RunQueueReport, TaskOutcome } from "../run-queue/report-schema";
import type { PassError, PassResult } from "./pass";

export type PassVerdict =
  | { kind: "ran"; report: RunQueueReport }
  | { kind: "stopped"; report: RunQueueReport; reason: string }
  | { kind: "failed"; report: RunQueueReport | null; cause: string }
  | { kind: "retry"; cause: string }
  | { kind: "refused"; error: PassError };

export const RETRIED_TAGS: readonly string[] = [
  "RunConfigUncommitted",
  "InvalidConfig",
  "RunBranchUnusable",
  "RunWorktreesLocation",
  "ConfigNotTrusted",
  "RunInProgress",
];

const SETTLING_RECOVERIES: readonly RecoveredKind[] = ["turn-settled", "committed"];
const IDLE_OUTCOMES: readonly TaskOutcome[] = ["unavailable", "skipped"];

export function classifyPass(result: PassResult): PassVerdict {
  if (result.kind === "none") {
    const code = result.exitCode === null ? "on a signal" : `with code ${result.exitCode}`;
    return { cause: `the pass exited ${code} without a report`, kind: "failed", report: null };
  }
  if (result.kind === "error") {
    const { error } = result;
    if (!RETRIED_TAGS.includes(error.tag)) return { error, kind: "refused" };
    return { cause: `${error.tag}: ${error.message}`, kind: "retry" };
  }
  const { report } = result;
  if (report.state !== "finished") {
    const reason = report.reason === null ? "" : `: ${report.reason}`;
    return { cause: `the pass ended ${report.state}${reason}`, kind: "failed", report };
  }
  if (report.reason !== null) return { kind: "stopped", reason: report.reason, report };
  return { kind: "ran", report };
}

export function didWork(report: RunQueueReport): boolean {
  const worked = report.tasks.some(
    (task) => task.outcome === "integrated" || (task.turnCount > 0 && !IDLE_OUTCOMES.includes(task.outcome)),
  );
  return worked || report.recovered.some((entry) => SETTLING_RECOVERIES.includes(entry.kind));
}

export function leftUnavailable(report: RunQueueReport): boolean {
  return report.tasks.some((task) => task.outcome === "unavailable");
}
