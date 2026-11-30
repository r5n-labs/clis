import { args, color, confirm, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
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
  type StaleOutcome,
  scopeHeading,
} from "../../reconcile";

const reconcileArgs = args({
  dryRun: { alias: "n", default: false, description: "List what would be deleted, delete nothing", type: "boolean" },
  yes: { alias: "y", default: false, description: "Delete without a confirmation prompt", type: "boolean" },
});

type ReconcileCtx = Ctx<typeof reconcileArgs>;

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

export class LegacyReconcileCommand extends BaseCommand {
  name = "reconcile";
  description = "Delete stale GitHub registrations of this home's runners";
  args = reconcileArgs;

  async execute(ctx: ReconcileCtx) {
    warnProfilesDeprecated();
    validateKnownArgs(ctx.args, reconcileArgs, "Run 'hydra legacy reconcile --help' for supported options");
    if (ctx.args.dryRun && ctx.args.yes) throw new Exit("Pass either --dry-run or --yes, not both");
    if (Object.keys(ctx.config.get("profiles")).length === 0) {
      throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
    }

    const github = connectFleet(ctx.config);
    const { scopes, unreadableHomes } = await compareFleet(ctx.config, github);
    if (scopes.length === 0) {
      log.info(color.dim("No GitHub profiles to reconcile."));
      return;
    }
    const stale = scopes.flatMap((scope) => scope.rows.filter(isStale).map((row) => ({ row, scope })));
    log.info(this.planLines(scopes, ctx.args.dryRun).join("\n"));
    for (const path of unreadableHomes) log.warn(color.yellow(`Cannot read the runner records of ${path}`));

    if (scopes.some((scope) => scope.rows.some(isBlocked))) {
      throw new Exit(
        "Not deleting: another Hydra home may record these runners",
        "Repair or move the home named above, then run hydra legacy reconcile again",
      );
    }
    if (stale.length === 0) {
      log.info(color.dim("Nothing to delete."));
      return;
    }
    if (ctx.args.dryRun) {
      log.info(
        `Would delete ${stale.length} registration(s). Run ${color.green("hydra legacy reconcile --yes")} to delete them.`,
      );
      return;
    }
    if (!(await this.confirmed(ctx, stale.length))) return;

    await this.deleteStale(github, stale);
  }

  private planLines(scopes: ScopeComparison[], dryRun: boolean): string[] {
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

  private async confirmed(ctx: ReconcileCtx, count: number): Promise<boolean> {
    if (ctx.args.yes) return true;
    if (!process.stdout.isTTY) {
      throw new Exit(
        "Deleting registrations requires confirmation",
        "Pass --yes to delete them, or --dry-run to only list them",
      );
    }
    return confirm({ initialValue: false, message: `Delete ${count} registration(s) from GitHub?` });
  }

  private async deleteStale(github: GitHubConnection, stale: StaleRegistration[]) {
    let deleted = 0;
    for (const { row, scope } of stale) {
      const outcome: ReconcileOutcome = hasRunnerFile(row.local)
        ? "returned"
        : await deleteStaleRunner(github, scope.target, row.github);
      if (outcome === "deleted") deleted++;
      const text = OUTCOME_TEXT[outcome];
      log.info(`${row.github.name} · id ${row.github.id} · ${outcome === "deleted" ? color.green(text) : text}`);
    }
    log.info(`${color.green("Deleted")} ${deleted} of ${stale.length} registration(s).`);
  }
}
