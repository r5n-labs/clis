import { color } from "@r5n/cli-core";
import type { GitHubRunner } from "../github";
import { describeGitHubTarget } from "../providers/github-url";
import { isStale, type KeepReason, type KeptRow, type LocalRunner, type RunnerRow } from "./compare";
import type { ScopeComparison } from "./fleet";

const KEEP_TEXT: Record<Exclude<KeepReason, "online">, string> = {
  busy: "busy",
  elsewhere: "recorded in another Hydra home",
  foreign: "name not managed here",
  local: "name used by a runner in this home",
  unreadable: "another Hydra home cannot be read",
  unrecorded: "not recorded in this home",
};

const ORPHANED_TEXT = "recorded, no runner here";

export function scopeHeading(scope: ScopeComparison): string {
  return `${color.bold(describeGitHubTarget(scope.target))} ${color.dim("on GitHub")}`;
}

export function githubState(runner: GitHubRunner): string {
  return `${runner.status}, ${runner.busy ? "busy" : "idle"}`;
}

export function keepText(row: KeptRow): string {
  return row.keep.map((reason) => (reason === "online" ? row.github.status : KEEP_TEXT[reason])).join(", ");
}

export function comparisonLines(scope: ScopeComparison): string[] {
  const lines = [scopeHeading(scope)];
  if (scope.rows.length === 0) return [...lines, color.dim("  No runners here or on GitHub.")];

  for (const row of scope.rows) lines.push(`  ${rowLine(row)}`);
  lines.push(color.dim(`  ${summary(scope.rows)}`));
  return lines;
}

function rowLine(row: RunnerRow): string {
  switch (row.placement) {
    case "both":
      return `${row.local.name}  ${row.local.status} · ${githubState(row.github)} · id ${row.github.id}`;
    case "local":
      return `${row.local.name}  ${localState(row.local)} · ${color.yellow("not on GitHub")}`;
    case "recorded":
      return `${row.local.name}  ${ORPHANED_TEXT} · ${registrationNote(row)}`;
    case "github":
      return `${row.github.name}  not in this home · ${registrationNote(row)}`;
  }
}

function localState(runner: LocalRunner): string {
  return runner.orphaned ? ORPHANED_TEXT : runner.status;
}

function registrationNote(row: KeptRow): string {
  const note = isStale(row) ? color.yellow("stale") : color.dim(`left alone: ${keepText(row)}`);
  return `${githubState(row.github)} · id ${row.github.id} · ${note}`;
}

function summary(rows: RunnerRow[]): string {
  const count = (placement: RunnerRow["placement"]) => rows.filter((row) => row.placement === placement).length;
  const both = count("both");
  const local = count("local");
  const recorded = count("recorded");
  const github = count("github");
  const stale = rows.filter(isStale).length;
  return [
    `${both + recorded + github} on GitHub, ${both + recorded + local} in this home:`,
    `${both} in both, ${recorded} recorded without a runner, ${local} only here, ${github} only on GitHub, ${stale} stale`,
  ].join(" ");
}
