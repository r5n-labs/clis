import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { color, log } from "@r5n/cli-core";
import { checkConsentArgs, consentArgs, proceedWith } from "../../consent";
import { defineCommand } from "../../define-command";
import { isLoaded, reloadAfterRemoval, unloadService } from "../../service/control";
import { requireProfiles } from "../../utils";
import { planService } from "./plan";

export type ServiceUninstallResult = { dryRun: boolean; label: string; path: string; removed: boolean };

export const serviceUninstall = defineCommand({
  name: "uninstall",
  description: "Remove the supervisor service; runners that are running keep running",
  tier: "advanced",
  args: consentArgs,
  json: true,
  examples: ["hydra service uninstall --yes"],
  run: async (ctx) => {
    checkConsentArgs(ctx.args);
    requireProfiles(ctx.config);
    const plan = planService(ctx.config);
    const present = existsSync(plan.placement.path) || (await isLoaded(plan.target));
    const result: ServiceUninstallResult = {
      dryRun: ctx.args.dryRun,
      label: plan.definition.label,
      path: plan.placement.path,
      removed: false,
    };

    const proceed = await proceedWith(ctx, result, present ? 1 : 0, {
      dry: `Would unload and remove ${plan.placement.path}. Run ${color.green("hydra service uninstall --yes")} to do it.`,
      empty: "No service is installed for this home.",
      question: `Remove ${plan.placement.path}?`,
    });
    if (!proceed) return;

    await reported(ctx.output, result, () => unloadService(plan.target));
    await rm(plan.placement.path, { force: true });
    result.removed = true;
    await reported(ctx.output, result, () => reloadAfterRemoval(plan.target));
    if (!ctx.json)
      log.info(`${color.green("Removed")} ${plan.placement.path}. Runners that were running keep running.`);
    ctx.output.result(result);
  },
});

async function reported(
  output: { result(data: unknown): void },
  result: ServiceUninstallResult,
  step: () => Promise<void>,
): Promise<void> {
  try {
    await step();
  } catch (error) {
    output.result(result);
    throw error;
  }
}
