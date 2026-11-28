import { type GitHubRunner, isOffline } from "../github";
import type { RunnerStatus } from "../providers";

export type LocalRunner = { agentId?: number; id: string; name: string; names: string[]; status: RunnerStatus };

export type KeepReason = "busy" | "elsewhere" | "foreign" | "local" | "online";

export type RunnerRow =
  | { github: GitHubRunner; local: LocalRunner; placement: "both" }
  | { local: LocalRunner; placement: "local" }
  | { github: GitHubRunner; keep: KeepReason[]; placement: "github" };

export type GitHubOnlyRow = Extract<RunnerRow, { placement: "github" }>;

export type ComparisonInput = {
  elsewhere: ReadonlySet<string>;
  github: readonly GitHubRunner[];
  local: readonly LocalRunner[];
  prefixes: readonly string[];
};

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const MANAGED_SUFFIX = "-[1-9][0-9]*";

export function compareRunners({ elsewhere, github, local, prefixes }: ComparisonInput): RunnerRow[] {
  const managed = prefixes.map((prefix) => new RegExp(`^${prefix.replace(REGEX_SPECIAL, "\\$&")}${MANAGED_SUFFIX}$`));
  const localNames = new Set(local.flatMap((runner) => runner.names.map(foldName)));
  const elsewhereNames = new Set([...elsewhere].map(foldName));
  const matched = new Set<LocalRunner>();
  const rows: RunnerRow[] = [];

  for (const runner of github) {
    const owner = matchLocal(runner, local);
    if (owner) {
      matched.add(owner);
      rows.push({ github: runner, local: owner, placement: "both" });
      continue;
    }

    const keep: KeepReason[] = [];
    if (!isOffline(runner)) keep.push("online");
    if (runner.busy) keep.push("busy");
    if (!managed.some((pattern) => pattern.test(runner.name))) keep.push("foreign");
    if (localNames.has(foldName(runner.name))) keep.push("local");
    if (elsewhereNames.has(foldName(runner.name))) keep.push("elsewhere");
    rows.push({ github: runner, keep, placement: "github" });
  }

  for (const runner of local) {
    if (!matched.has(runner)) rows.push({ local: runner, placement: "local" });
  }

  return rows.sort((a, b) => rowName(a).localeCompare(rowName(b), undefined, { numeric: true }));
}

export function isStale(row: RunnerRow): row is GitHubOnlyRow {
  return row.placement === "github" && row.keep.length === 0;
}

export function rowName(row: RunnerRow): string {
  return row.placement === "github" ? row.github.name : row.local.name;
}

function matchLocal(runner: GitHubRunner, local: readonly LocalRunner[]): LocalRunner | undefined {
  return (
    local.find((candidate) => candidate.agentId === runner.id) ??
    local.find(
      (candidate) =>
        candidate.agentId === undefined && candidate.names.some((name) => foldName(name) === foldName(runner.name)),
    )
  );
}

function foldName(name: string): string {
  return name.toLowerCase();
}
