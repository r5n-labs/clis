import { color } from "@r5n/cli-core";
import type { InstallScope } from "../services/integrations/scope";
import type { Kept, UninstallAction, UninstallRow, UninstallRowKind } from "../services/uninstall/types";
import { pad } from "./doctor-render";
import { ACTION_WIDTH, FILE_WIDTH, fitLine, wrap } from "./install-render";

export type UninstallReport = {
  root: string | null;
  scope: InstallScope;
  dryRun: boolean;
  ok: boolean;
  targets: UninstallRow[];
  kept: Kept[];
};

const INDENT = "  ";
const DETAIL_WIDTH = 66;
const MAX_TEXT_WIDTH = 72;
const ACTION_ORDER: readonly UninstallAction[] = ["removed", "restored", "unchanged", "skipped", "failed"];
const PLAN_WORDS: Readonly<Record<UninstallAction, string>> = {
  failed: "failed",
  removed: "remove",
  restored: "restore",
  skipped: "skip",
  unchanged: "unchanged",
};

function nothingToRemove(report: UninstallReport): boolean {
  return report.targets.length === 0;
}

const ROW_LABELS: Readonly<Record<UninstallRowKind, string>> = {
  git: "git hook",
  hooks: "hooks",
  manifest: "user install manifest",
  mcp: "MCP server of ari 0.7",
  memory: "auto memory",
  skill: "skills of ari 0.7",
  "user-skill": "ari skill",
};

export function rowName(row: Pick<UninstallRow, "agent" | "kind">): string {
  if (row.kind === "git") return ROW_LABELS.git;
  return `${row.agent ?? ""} ${ROW_LABELS[row.kind]}`.trim();
}

export function planText(rows: readonly UninstallRow[]): string {
  return rows.flatMap((row) => rowLines(row, true)).join("\n");
}

function resultText(report: UninstallReport): string {
  return report.targets.flatMap((row) => rowLines(row, report.dryRun)).join("\n");
}

export function keptText(kept: readonly Kept[]): string {
  return kept
    .flatMap((item) => [
      ...wrap(item.what, MAX_TEXT_WIDTH),
      ...wrap(item.how, MAX_TEXT_WIDTH - INDENT.length).map((line) => color.dim(`${INDENT}${line}`)),
    ])
    .join("\n");
}

export function countsText(rows: readonly UninstallRow[]): string {
  const counts = ACTION_ORDER.flatMap((action) => {
    const count = rows.filter((row) => row.action === action).length;
    return count === 0 ? [] : [`${count} ${action}`];
  });
  return counts.length === 0 ? "Nothing to remove" : counts.join(", ");
}

export function renderUninstall(report: UninstallReport): string {
  const verdict = report.dryRun ? "Dry run: nothing was written" : countsText(report.targets);
  const rows = nothingToRemove(report) ? [] : [resultText(report), ""];
  const kept = nothingToRemove(report) ? [] : ["", "Kept", keptText(report.kept)];
  return [...rows, verdict, ...kept].join("\n");
}

function rowLines(row: UninstallRow, planned: boolean): string[] {
  const word = pad(planned ? PLAN_WORDS[row.action] : row.action, ACTION_WIDTH);
  const file = pad(row.file ?? "", FILE_WIDTH);
  const lead = `${INDENT}${coloured(row.action, word)}${file}${color.dim(rowName(row))}`;
  const extra = [row.detail, row.reason, row.hint].flatMap((text) =>
    text === null
      ? []
      : wrap(text, DETAIL_WIDTH).map((line) => `${INDENT}${" ".repeat(ACTION_WIDTH)}${color.dim(line)}`),
  );
  return [fitLine(lead), ...extra];
}

function coloured(action: UninstallAction, word: string): string {
  switch (action) {
    case "removed":
    case "restored":
      return color.green(word);
    case "failed":
      return color.red(word);
    case "skipped":
      return color.yellow(word);
    case "unchanged":
      return color.dim(word);
  }
}
