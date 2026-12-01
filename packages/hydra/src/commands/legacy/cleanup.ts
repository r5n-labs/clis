import { args, type ConfigManager, color, confirm, Exit, log, UsageError } from "@r5n/cli-core";
import { hasTerminal } from "../../consent";
import { DEFAULT_CLEANUP_OLDER_THAN_DAYS } from "../../constants";
import { defineCommand } from "../../define-command";
import { homeOf, statePaths } from "../../home";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import type { CleanupReport } from "../../providers";
import {
  formatFileSize,
  isAutoCleanupDue,
  performCleanup,
  resolveCleanupConfig,
  totalFreedBytes,
} from "../../providers";
import type { CleanupTarget, HydraConfig } from "../../types";

const DAYS_UNSET = 0;

const TARGET_UNITS: Record<CleanupTarget, string> = { logs: "file(s)", shared: "version(s)", work: "item(s)" };

const WORK_QUESTION = "Delete _work contents (checkouts and caches) of stopped runners?";

export type CleanupResult = {
  dryRun: boolean;
  freedBytes: number;
  olderThanDays: number;
  report: CleanupReport;
  targets: CleanupTarget[];
};

export const legacyCleanup = defineCommand({
  name: "cleanup",
  description: "Remove logs, workspaces, and old runner versions",
  args: args({
    days: {
      alias: "d",
      default: DAYS_UNSET,
      description: "Override log retention",
      displayDefault: `config or ${DEFAULT_CLEANUP_OLDER_THAN_DAYS} days`,
      type: "number",
    },
    dryRun: { alias: "n", default: false, description: "Preview cleanup without deleting", type: "boolean" },
    logs: { alias: "l", default: false, description: "Remove old diagnostic logs", type: "boolean" },
    shared: { alias: "s", default: false, description: "Remove unused runner versions", type: "boolean" },
    work: { alias: "w", default: false, description: "Clear stopped runners' workspaces", type: "boolean" },
    yes: { alias: "y", default: false, description: "Clear workspaces without a confirmation prompt", type: "boolean" },
  }),
  json: true,
  examples: ["hydra legacy cleanup --dry-run", "hydra legacy cleanup --work --yes", "hydra legacy cleanup --json"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const profiles = ctx.config.get("profiles");
    if (Object.keys(profiles).length === 0) {
      throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
    }

    const resolved = resolveCleanupConfig(ctx.config.get("cleanup"));
    const explicit = (["logs", "work", "shared"] as const).filter((target) => ctx.args[target]);
    const requested = explicit.length > 0 ? [...explicit] : resolved.targets;
    const olderThanDays = ctx.args.days > DAYS_UNSET ? ctx.args.days : resolved.olderThanDays;
    const clearWork = requested.includes("work") && !ctx.args.dryRun && !ctx.args.yes;
    if (clearWork && (ctx.json || !hasTerminal())) {
      throw new UsageError(
        "Clearing workspaces requires confirmation",
        "Pass --yes to clear them, or --dry-run to preview what would be removed",
      );
    }
    const keepWork = clearWork && !(await confirm({ initialValue: false, message: WORK_QUESTION }));
    const targets = keepWork ? requested.filter((target) => target !== "work") : requested;

    const report = await runCleanup(ctx.config, targets, olderThanDays, ctx.args.dryRun);
    if (!ctx.args.dryRun)
      ctx.config.set("cleanup", { ...ctx.config.get("cleanup"), lastRun: new Date().toISOString() });

    const result: CleanupResult = {
      dryRun: ctx.args.dryRun,
      freedBytes: totalFreedBytes(report),
      olderThanDays,
      report,
      targets,
    };
    ctx.output.result(result, renderReport);
    if (report.shared?.error) {
      throw new Exit(
        `Kept every runner version: ${report.shared.error}`,
        "Fix the access problem and run hydra legacy cleanup --shared again",
        undefined,
        { tag: "SharedCleanupSkipped" },
      );
    }
  },
});

export async function maybeAutoCleanup(config: ConfigManager<HydraConfig>): Promise<void> {
  try {
    const resolved = resolveCleanupConfig(config.get("cleanup"));
    if (!resolved.auto) return;
    if (!isAutoCleanupDue(resolved, Date.now())) return;

    const report = await runCleanup(config, resolved.targets, resolved.olderThanDays, false);
    config.set("cleanup", { ...config.get("cleanup"), lastRun: new Date().toISOString() });

    const freed = totalFreedBytes(report);
    if (freed > 0) log.info(color.dim(`Auto cleanup freed ${formatFileSize(freed)}`));
    if (report.shared?.error) log.warn(color.yellow(`Auto cleanup kept every runner version: ${report.shared.error}`));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log.warn(color.yellow(`Auto cleanup failed: ${message}`));
  }
}

async function runCleanup(
  config: ConfigManager<HydraConfig>,
  targets: CleanupTarget[],
  olderThanDays: number,
  dryRun: boolean,
): Promise<CleanupReport> {
  return performCleanup({
    dryRun,
    entries: config.get("runners") ?? [],
    now: Date.now(),
    olderThanDays,
    profileDirectories: Object.values(config.get("profiles")).map((profile) => profile.directory),
    sharedDir: statePaths(homeOf(config)).shared,
    targets,
  });
}

function renderReport({ dryRun, freedBytes, report }: CleanupResult): string {
  const lines: string[] = [];

  for (const [target, outcome] of Object.entries(report) as [CleanupTarget, CleanupReport[CleanupTarget]][]) {
    if (!outcome) continue;
    if (outcome.error) {
      lines.push(`${color.bold(target)}: ${color.yellow(`skipped, ${outcome.error}`)}`);
      continue;
    }

    const unit = TARGET_UNITS[target];
    const size = formatFileSize(outcome.freedBytes);
    const summary = dryRun
      ? `would remove ${outcome.removed} ${unit}, ${size}`
      : `removed ${outcome.removed} ${unit}, freed ${size}`;

    lines.push(`${color.bold(target)}: ${outcome.removed > 0 ? summary : color.dim("nothing to do")}`);

    if (outcome.skipped.length > 0) {
      lines.push(color.dim(`  skipped running runner(s): ${outcome.skipped.join(", ")}`));
    }
  }

  if (lines.length === 0) return color.dim("Nothing to clean.");
  lines.push(color.dim(`${dryRun ? "Would free" : "Freed"} ${formatFileSize(freedBytes)} total`));
  return lines.join("\n");
}
