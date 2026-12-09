import { type ConfigManager, color, Exit, log } from "@r5n/cli-core";
import { type GitHubConnection, githubConnection } from "../github";
import {
  anyBlocked,
  compareFleet,
  deleteStaleRegistration,
  githubState,
  isStale,
  keepText,
  type ReconcileOutcome,
  type ScopeComparison,
  type ScopeDocument,
  type StaleRegistration,
  scopeDocument,
  scopeHeading,
  staleRegistrations,
} from "../reconcile";
import type { HydraConfig } from "../types";

const OUTCOME_TEXT: Record<ReconcileOutcome, string> = {
  busy: "kept: GitHub reports it busy",
  changed: "kept: it is no longer offline and idle",
  deleted: "deleted",
  gone: "already gone",
  renamed: "kept: GitHub lists it under another name now",
  returned: "kept: its directory in this home holds a runner again",
};

export type RegistrationDeletion = { id: number; name: string; outcome: ReconcileOutcome };

export type RegistrationsResult = { deleted: RegistrationDeletion[]; scopes: ScopeDocument[]; stale: number };

export type RegistrationPlan = { github: GitHubConnection; result: RegistrationsResult; stale: StaleRegistration[] };

export async function planRegistrations(
  config: ConfigManager<HydraConfig>,
  { dryRun, json }: { dryRun: boolean; json: boolean },
): Promise<RegistrationPlan> {
  const github = githubConnection(config);
  const { scopes, unreadableHomes } = await compareFleet(config, github);
  const stale = staleRegistrations(scopes);
  const result: RegistrationsResult = { deleted: [], scopes: scopes.map(scopeDocument), stale: stale.length };
  if (!json) log.info(scopes.length === 0 ? color.dim("No GitHub profiles to compare.") : planLines(scopes, dryRun));
  for (const path of unreadableHomes) log.warn(color.yellow(`Cannot read the runner records of ${path}`));

  if (anyBlocked(scopes)) {
    throw new Exit(
      "Not deleting: another Hydra home may record these runners",
      "Repair or move the home named above, then run hydra cleanup --registrations again",
      undefined,
      { tag: "RegistrationsBlocked" },
    );
  }
  return { github, result, stale };
}

export async function deleteRegistrations(
  { github, stale }: RegistrationPlan,
  json: boolean,
): Promise<RegistrationDeletion[]> {
  const outcomes: RegistrationDeletion[] = [];
  for (const registration of stale) {
    const { row } = registration;
    const outcome = await deleteStaleRegistration(github, registration);
    outcomes.push({ id: row.github.id, name: row.github.name, outcome });
    const text = OUTCOME_TEXT[outcome];
    if (!json)
      log.info(`${row.github.name} · id ${row.github.id} · ${outcome === "deleted" ? color.green(text) : text}`);
  }
  return outcomes;
}

export function registrationSummary({ deleted, stale }: RegistrationsResult, dryRun: boolean): string {
  if (stale === 0) return color.dim("Nothing to delete.");
  if (dryRun) {
    return `Would delete ${stale} registration(s). Run ${color.green("hydra cleanup --registrations --yes")} to delete them.`;
  }
  const count = deleted.filter(({ outcome }) => outcome === "deleted").length;
  return `${color.green("Deleted")} ${count} of ${stale} registration(s).`;
}

function planLines(scopes: ScopeComparison[], dryRun: boolean): string {
  const lines: string[] = [];
  for (const scope of scopes) {
    if (lines.length > 0) lines.push("");
    lines.push(scopeHeading(scope));
    const differing = scope.rows.filter((row) => row.placement !== "both");
    if (differing.length === 0) lines.push(color.dim("  Every runner here matches a registration on GitHub."));

    for (const row of differing) {
      if (row.placement === "local") {
        lines.push(`  ${row.local.name} ${color.dim("is in this home but not registered on GitHub")}`);
        continue;
      }
      const runner = `${row.github.name} · id ${row.github.id}`;
      lines.push(
        isStale(row)
          ? `  ${color.red(dryRun ? "would delete" : "delete")} ${runner} · ${githubState(row.github)}`
          : `  ${color.dim("keep")} ${runner} · ${keepText(row)}`,
      );
    }
  }
  return lines.join("\n");
}
