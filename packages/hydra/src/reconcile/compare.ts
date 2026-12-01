import { type GitHubRunner, isOffline } from "../github";
import type { RunnerStatus } from "../providers";

export type LocalRunner = {
  agentId?: number;
  directory: string;
  id: string;
  name: string;
  names: string[];
  orphaned: boolean;
  status: RunnerStatus;
};

export type KeepReason = "busy" | "elsewhere" | "foreign" | "local" | "online" | "unreadable" | "unrecorded";

export type RunnerRow =
  | { github: GitHubRunner; local: LocalRunner; placement: "both" }
  | { local: LocalRunner; placement: "local" }
  | { github: GitHubRunner; keep: KeepReason[]; local: LocalRunner; placement: "recorded" }
  | { github: GitHubRunner; keep: KeepReason[]; placement: "github" };

export type RecordedRow = Extract<RunnerRow, { placement: "recorded" }>;

export type KeptRow = Extract<RunnerRow, { keep: KeepReason[] }>;

export type ComparisonInput = {
  elsewhere: ReadonlySet<string>;
  elsewhereUnreadable: boolean;
  github: readonly GitHubRunner[];
  local: readonly LocalRunner[];
  prefixes: readonly string[];
  protectedNames?: ReadonlySet<string>;
};

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const MANAGED_SUFFIX = "-[1-9][0-9]*";
const KEEP_ORDER: readonly KeepReason[] = ["unrecorded", "online", "busy", "foreign", "local", "elsewhere"];

export function compareRunners({
  elsewhere,
  elsewhereUnreadable,
  github,
  local,
  prefixes,
  protectedNames = new Set(),
}: ComparisonInput): RunnerRow[] {
  const managed = prefixes.map((prefix) => new RegExp(`^${prefix.replace(REGEX_SPECIAL, "\\$&")}${MANAGED_SUFFIX}$`));
  const live = local.filter((runner) => !runner.orphaned);
  const orphans = local.filter((runner) => runner.orphaned);
  const homeNames = [...protectedNames].map(foldName);
  const liveNames = new Set([...foldedNames(live), ...homeNames]);
  const localNames = new Set([...foldedNames(local), ...homeNames]);
  const elsewhereNames = new Set([...elsewhere].map(foldName));
  const matched = new Set<LocalRunner>();
  const rows: RunnerRow[] = [];

  for (const runner of github) {
    const name = foldName(runner.name);
    const owner = matchLocal(runner, live, matched);
    if (owner) {
      matched.add(owner);
      rows.push({ github: runner, local: owner, placement: "both" });
      continue;
    }

    const nameChecks = {
      elsewhere: elsewhereNames.has(name),
      foreign: !managed.some((pattern) => pattern.test(runner.name)),
    };
    const record = matchLocal(runner, orphans, matched);
    if (!record) {
      const keep = reasons({ ...nameChecks, local: localNames.has(name), unrecorded: true });
      rows.push({ github: runner, keep, placement: "github" });
      continue;
    }

    matched.add(record);
    const keep = reasons({ ...nameChecks, busy: runner.busy, local: liveNames.has(name), online: !isOffline(runner) });
    rows.push({
      github: runner,
      keep: keep.length === 0 && elsewhereUnreadable ? ["unreadable"] : keep,
      local: record,
      placement: "recorded",
    });
  }

  for (const runner of local) {
    if (!matched.has(runner)) rows.push({ local: runner, placement: "local" });
  }

  return rows.sort((a, b) => rowName(a).localeCompare(rowName(b), undefined, { numeric: true }));
}

export function isStale(row: RunnerRow): row is RecordedRow {
  return row.placement === "recorded" && row.keep.length === 0;
}

export function isBlocked(row: RunnerRow): boolean {
  return row.placement === "recorded" && row.keep.includes("unreadable");
}

export function rowName(row: RunnerRow): string {
  return row.placement === "github" ? row.github.name : row.local.name;
}

function reasons(checks: Partial<Record<KeepReason, boolean>>): KeepReason[] {
  return KEEP_ORDER.filter((reason) => checks[reason]);
}

function matchLocal(
  runner: GitHubRunner,
  local: readonly LocalRunner[],
  matched: ReadonlySet<LocalRunner>,
): LocalRunner | undefined {
  const free = local.filter((candidate) => !matched.has(candidate));
  return (
    free.find((candidate) => candidate.agentId === runner.id) ??
    free.find(
      (candidate) =>
        candidate.agentId === undefined && candidate.names.some((name) => foldName(name) === foldName(runner.name)),
    )
  );
}

function foldedNames(runners: readonly LocalRunner[]): Set<string> {
  return new Set(runners.flatMap((runner) => runner.names.map(foldName)));
}

function foldName(name: string): string {
  return name.toLowerCase();
}
