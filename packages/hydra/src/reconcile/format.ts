import { color } from "@r5n/cli-core";
import type { GitHubRunner } from "../github";
import { describeGitHubTarget } from "../providers/github-url";
import { type GitHubOnlyRow, isStale, type KeepReason, type RunnerRow } from "./compare";
import type { ScopeComparison } from "./fleet";

const KEEP_TEXT: Record<Exclude<KeepReason, "online">, string> = {
  busy: "busy",
  elsewhere: "recorded in another Hydra home",
  foreign: "name not managed here",
  local: "name used by a runner in this home",
};

export function scopeHeading(scope: ScopeComparison): string {
  return `${color.bold(describeGitHubTarget(scope.target))} ${color.dim("on GitHub")}`;
}

export function githubState(runner: GitHubRunner): string {
  return `${runner.status}, ${runner.busy ? "busy" : "idle"}`;
}

export function keepText(row: GitHubOnlyRow): string {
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
      return `${row.local.name}  ${row.local.status} · ${color.yellow("not on GitHub")}`;
    case "github": {
      const note = isStale(row) ? color.yellow("stale") : color.dim(`left alone: ${keepText(row)}`);
      return `${row.github.name}  not in this home · ${githubState(row.github)} · id ${row.github.id} · ${note}`;
    }
  }
}

function summary(rows: RunnerRow[]): string {
  const count = (placement: RunnerRow["placement"]) => rows.filter((row) => row.placement === placement).length;
  const both = count("both");
  const local = count("local");
  const github = count("github");
  const stale = rows.filter(isStale).length;
  return `${both + github} on GitHub, ${both + local} in this home: ${both} in both, ${local} only here, ${github} only on GitHub, ${stale} stale`;
}
