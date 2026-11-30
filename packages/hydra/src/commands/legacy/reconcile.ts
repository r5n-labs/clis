import { color, Exit, log } from "@r5n/cli-core";
import { checkConsentArgs, consentArgs, consented } from "../../consent";
import { defineCommand } from "../../define-command";
import type { GitHubConnection } from "../../github";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import {
  compareFleet,
  connectFleet,
  deleteStaleRunner,
  githubState,
  hasRunnerFile,
  isBlocked,
  isStale,
  keepText,
  type RecordedRow,
  type ScopeComparison,
  type ScopeDocument,
  type StaleOutcome,
  scopeDocument,
  scopeHeading,
} from "../../reconcile";

type StaleRegistration = { row: RecordedRow; scope: ScopeComparison };

type ReconcileOutcome = StaleOutcome | "returned";

const OUTCOME_TEXT: Record<ReconcileOutcome, string> = {
  busy: "kept: GitHub reports it busy",
  changed: "kept: it is no longer offline and idle",
  deleted: "deleted",
  gone: "already gone",
  renamed: "kept: GitHub lists it under another name now",
  returned: "kept: its directory in this home holds a runner again",
};

export type ReconcileResult = {
  deleted: { id: number; name: string; outcome: ReconcileOutcome }[];
  dryRun: boolean;
  scopes: ScopeDocument[];
  stale: number;
};

export const legacyReconcile = defineCommand({
  name: "reconcile",
  description: "Delete stale GitHub registrations of this home's runners",
  args: consentArgs,
  json: true,
  examples: ["hydra legacy reconcile --dry-run", "hydra legacy reconcile --yes --json"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    checkConsentArgs(ctx.args);
    if (Object.keys(ctx.config.get("profiles")).length === 0) {
      throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
    }

    const github = connectFleet(ctx.config);
    const { scopes, unreadableHomes } = await compareFleet(ctx.config, github);
    const result: ReconcileResult = {
      deleted: [],
      dryRun: ctx.args.dryRun,
      scopes: scopes.map(scopeDocument),
      stale: 0,
    };
    if (scopes.length === 0) {
      log.info(color.dim("No GitHub profiles to reconcile."));
      ctx.output.result(result);
      return;
    }
    const stale = scopes.flatMap((scope) => scope.rows.filter(isStale).map((row) => ({ row, scope })));
    result.stale = stale.length;
    log.info(planLines(scopes, ctx.args.dryRun).join("\n"));
    for (const path of unreadableHomes) log.warn(color.yellow(`Cannot read the runner records of ${path}`));

    if (scopes.some((scope) => scope.rows.some(isBlocked))) {
      throw new Exit(
        "Not deleting: another Hydra home may record these runners",
        "Repair or move the home named above, then run hydra legacy reconcile again",
      );
    }
    if (stale.length === 0) {
      log.info(color.dim("Nothing to delete."));
      ctx.output.result(result);
      return;
    }
    if (ctx.args.dryRun) {
      log.info(
        `Would delete ${stale.length} registration(s). Run ${color.green("hydra legacy reconcile --yes")} to delete them.`,
      );
      ctx.output.result(result);
      return;
    }
    const question = `Delete ${stale.length} registration(s) from GitHub?`;
    if (!(await consented(ctx, question, "Deleting registrations requires confirmation"))) return;

    result.deleted = await deleteStale(github, stale);
    ctx.output.result(result);
  },
});

function planLines(scopes: ScopeComparison[], dryRun: boolean): string[] {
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
  return lines;
}

async function deleteStale(github: GitHubConnection, stale: StaleRegistration[]): Promise<ReconcileResult["deleted"]> {
  const outcomes: ReconcileResult["deleted"] = [];
  for (const { row, scope } of stale) {
    const outcome: ReconcileOutcome = hasRunnerFile(row.local)
      ? "returned"
      : await deleteStaleRunner(github, scope.target, row.github);
    outcomes.push({ id: row.github.id, name: row.github.name, outcome });
    const text = OUTCOME_TEXT[outcome];
    log.info(`${row.github.name} · id ${row.github.id} · ${outcome === "deleted" ? color.green(text) : text}`);
  }
  const deleted = outcomes.filter(({ outcome }) => outcome === "deleted").length;
  log.info(`${color.green("Deleted")} ${deleted} of ${stale.length} registration(s).`);
  return outcomes;
}
