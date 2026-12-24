import { color } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import type { UserAgent } from "../services/hooks/user-hooks";
import type { InstallCheck, TargetAction } from "../services/install/types";
import { rowName, type UserFile, type UserRow, type UserWarning } from "../services/install/user-install";
import { pad } from "./doctor-render";
import { ACTION_WIDTH } from "./install-render";

export type UserInstallReport = {
  scope: "user";
  home: string;
  check: boolean;
  dryRun: boolean;
  ok: boolean;
  upToDate: boolean;
  agents: UserAgent[];
  targets: UserRow[];
  files: UserFile[];
  warnings: UserWarning[];
  checks: InstallCheck[];
  next: string[];
  manifest: { file: string; action: TargetAction };
};

const INDENT = "  ";
const NAME_WIDTH = 34;
const PLAN_WORDS: Readonly<Record<TargetAction, string>> = {
  created: "create",
  failed: "fail",
  pending: "not run",
  skipped: "skip",
  unchanged: "unchanged",
  updated: "update",
};

export function renderUserReport(report: UserInstallReport): string {
  const targets = report.targets.flatMap((row) => rowLines(row, report.dryRun ? PLAN_WORDS[row.action] : row.action));
  const warnings = report.warnings.flatMap((warning) => [`warning: ${warning.message}`, `${INDENT}${warning.fix}`]);
  const checks = report.checks.map(
    (check) =>
      `check ${check.ok ? "ok" : "FAILED"}: ${check.name}: ${check.detail}${check.hint === null ? "" : ` (${check.hint})`}`,
  );
  const diffs = report.files.flatMap((file) => ["", `--- ${file.file}`, ...file.diff.map(escapeHidden)]);
  const finished = report.ok && !report.dryRun;
  const next = finished ? report.next.map((line) => `next: ${line}`) : [];
  const undo = finished ? userUndoLines(report) : [];
  const undoBlock = undo.length === 0 ? [] : ["", "To undo", ...undo.map((line) => `${INDENT}${line}`)];
  return [...targets, ...warnings, ...checks, ...diffs, ...statusLines(report), ...next, ...undoBlock].join("\n");
}

export function userUndoLines(report: UserInstallReport): string[] {
  return [...new Set(report.targets.flatMap((row) => (row.undo === null ? [] : [row.undo])))];
}

export function userPlanText(rows: readonly UserRow[]): string {
  return rows.flatMap((row) => rowLines(row, PLAN_WORDS[row.action], true)).join("\n");
}

export function userSummaryText(report: UserInstallReport): string {
  const counts = (["created", "updated", "unchanged", "skipped", "failed", "pending"] as const)
    .map((action) => [action, report.targets.filter((row) => row.action === action).length] as const)
    .filter(([, count]) => count > 0)
    .map(([action, count]) => `${count} ${action === "pending" ? "not run" : action}`);
  return [counts.join(" · "), "", color.bold("Next"), ...report.next.map((line) => `${INDENT}${line}`)].join("\n");
}

function rowLines(row: UserRow, word: string, dim = false): string[] {
  const head = `${pad(word, ACTION_WIDTH)}${pad(rowName(row), NAME_WIDTH)} ${escapeHidden(row.file)}`;
  const link = row.link === null ? [] : [`${INDENT}through the link to ${escapeHidden(row.link)}`];
  const notes = [row.reason, row.hint === null ? null : `(${row.hint})`].filter((part) => part !== null);
  const detail = notes.length === 0 ? [] : [`${INDENT}${escapeHidden(notes.join(" "))}`];
  return [head, ...link, ...detail].map((line, index) => (dim && index > 0 ? color.dim(line) : line));
}

function statusLines(report: UserInstallReport): string[] {
  if (report.check) {
    return [
      report.ok ? "Up to date: nothing would change and every check passed" : "Not up to date, or a check failed",
    ];
  }
  if (report.dryRun) return ["Dry run: nothing was written"];
  return report.upToDate ? ["Everything is up to date"] : [];
}
