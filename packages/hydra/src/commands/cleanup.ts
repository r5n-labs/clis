import { args, type ConfigManager, color, Exit, errorMessage, log } from "@r5n/cli-core";
import { consented } from "../consent";
import { DEFAULT_CLEANUP_OLDER_THAN_DAYS } from "../constants";
import { defineCommand } from "../define-command";
import { homeOf, statePaths } from "../home";
import type { CleanupReport } from "../providers";
import { formatFileSize, isAutoCleanupDue, performCleanup, resolveCleanupConfig, totalFreedBytes } from "../providers";
import type { CleanupTarget, HydraConfig } from "../types";
import { requireProfiles } from "../utils";
import {
  deleteRegistrations,
  planRegistrations,
  type RegistrationPlan,
  type RegistrationsResult,
  registrationSummary,
} from "./registrations";

const DAYS_UNSET = 0;
const REGISTRATIONS_REFUSAL = "Deleting registrations requires confirmation";

const TARGET_UNITS: Record<CleanupTarget, string> = { logs: "file(s)", shared: "version(s)", work: "item(s)" };

const WORK_QUESTION = "Delete _work contents (checkouts and caches) of stopped runners?";
const LOCAL_TARGETS = ["logs", "work", "shared"] as const;

export type CleanupResult = {
  dryRun: boolean;
  freedBytes: number;
  olderThanDays: number;
  registrations?: RegistrationsResult;
  report: CleanupReport;
  targets: CleanupTarget[];
};

export const cleanup = defineCommand({
  name: "cleanup",
  description: "Remove logs, workspaces and old runner versions; --registrations deletes stale GitHub registrations",
  tier: "advanced",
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
    registrations: {
      alias: "r",
      default: false,
      description: "Delete GitHub registrations of runners this home records but no longer has",
      type: "boolean",
    },
    shared: { alias: "s", default: false, description: "Remove unused runner versions", type: "boolean" },
    work: { alias: "w", default: false, description: "Clear stopped runners' workspaces", type: "boolean" },
    yes: {
      alias: "y",
      default: false,
      description: "Clear workspaces and delete registrations without a confirmation prompt",
      type: "boolean",
    },
  }),
  json: true,
  examples: [
    "hydra cleanup --dry-run",
    "hydra cleanup --work --yes",
    "hydra cleanup --registrations --dry-run",
    "hydra cleanup --registrations --yes --json",
  ],
  run: async (ctx) => {
    requireProfiles(ctx.config);

    const resolved = resolveCleanupConfig(ctx.config.get("cleanup"));
    const explicit = LOCAL_TARGETS.filter((target) => ctx.args[target]);
    const requested = explicit.length > 0 || ctx.args.registrations ? [...explicit] : resolved.targets;
    const plan = ctx.args.registrations
      ? await planRegistrations(ctx.config, { dryRun: ctx.args.dryRun, json: ctx.json })
      : undefined;
    const olderThanDays = ctx.args.days > DAYS_UNSET ? ctx.args.days : resolved.olderThanDays;
    const keepWork =
      requested.includes("work") &&
      !ctx.args.dryRun &&
      !(await consented(
        ctx,
        WORK_QUESTION,
        "Clearing workspaces requires confirmation",
        "Pass --yes to clear them, or --dry-run to preview what would be removed",
      ));
    const targets = keepWork ? requested.filter((target) => target !== "work") : requested;
    const deleting = plan !== undefined && (await registrationConsent(ctx, plan));

    const report = await runCleanup(ctx.config, targets, olderThanDays, ctx.args.dryRun);
    if (!ctx.args.dryRun && targets.length > 0)
      ctx.config.set("cleanup", { ...ctx.config.get("cleanup"), lastRun: new Date().toISOString() });
    if (plan && deleting) plan.result.deleted = await deleteRegistrations(plan, ctx.json);

    const result: CleanupResult = {
      dryRun: ctx.args.dryRun,
      freedBytes: totalFreedBytes(report),
      olderThanDays,
      report,
      targets,
      ...(plan ? { registrations: plan.result } : {}),
    };
    ctx.output.result(result, renderReport);
    if (report.shared?.error) {
      throw new Exit(
        `Kept every runner version: ${report.shared.error}`,
        "Fix the access problem and run hydra cleanup --shared again",
        undefined,
        { tag: "SharedCleanupSkipped" },
      );
    }
  },
});

async function registrationConsent(
  ctx: { readonly args: { dryRun: boolean; yes: boolean }; readonly json: boolean },
  plan: RegistrationPlan,
): Promise<boolean> {
  if (ctx.args.dryRun || plan.stale.length === 0) return false;
  return consented(ctx, `Delete ${plan.stale.length} registration(s) from GitHub?`, REGISTRATIONS_REFUSAL);
}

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
    log.warn(color.yellow(`Auto cleanup failed: ${errorMessage(error)}`));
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

function renderReport({ dryRun, freedBytes, registrations, report, targets }: CleanupResult): string {
  const summary = registrations ? [registrationSummary(registrations, dryRun)] : [];
  if (targets.length === 0 && registrations) return summary.join("\n");
  return [localLines(dryRun, freedBytes, report), ...summary].join("\n");
}

function localLines(dryRun: boolean, freedBytes: number, report: CleanupReport): string {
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
