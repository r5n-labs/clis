import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { color, confirm, Exit, log, positionals, spinner, UsageError } from "@r5n/cli-core";
import { checkConsentArgs, consentArgs, hasTerminal } from "../../consent";
import { defineCommand } from "../../define-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import { createProvider, RUNNER_FILE } from "../../providers";
import { assertRecordedDirectory, dropRunnerRecords } from "../../runner-records";
import type { RunnerEntry } from "../../types";
import { resolveProfile, resolveRunnerIds } from "../../utils";

export type RemovalPlan = { directory: string; id: string; registered: boolean };

export type RemoveResult = { dryRun: boolean; plan: RemovalPlan[]; profile: string; removed: string[] };

export const legacyRemove = defineCommand({
  name: "remove",
  description: "Stop, deregister and delete runners; removing every runner of a profile needs --yes or a prompt",
  args: consentArgs,
  positionals: positionals({
    profile: { description: "Profile to use" },
    ids: { description: "Runner IDs (all by default)", variadic: true },
  }),
  json: true,
  examples: [
    "hydra legacy remove default runner-2",
    "hydra legacy remove default --dry-run",
    "hydra legacy remove default --yes",
  ],
  run: async (ctx) => {
    warnProfilesDeprecated();
    checkConsentArgs(ctx.args);
    const { name: profileName, profile } = resolveProfile(ctx.config, ctx.positionals.profile);

    const profileEntries = (ctx.config.get("runners") ?? []).filter((entry) => entry.profile === profileName);
    if (profileEntries.length === 0) {
      throw new Exit(`No runners found for profile "${profileName}"`, "Run hydra legacy create to provision runners");
    }

    const requested = ctx.positionals.ids ?? [];
    const ids = resolveRunnerIds(
      requested,
      profileEntries.map((entry) => entry.id),
    );
    const selected = ids.map((id) => profileEntries.find((entry) => entry.id === id) as RunnerEntry);
    for (const entry of selected) assertRecordedDirectory(profile, entry);
    const plan = selected.map((entry) => ({
      directory: entry.directory,
      id: entry.id,
      registered: existsSync(join(entry.directory, RUNNER_FILE)),
    }));
    const result: RemoveResult = { dryRun: ctx.args.dryRun, plan, profile: profileName, removed: [] };

    log.info(planText(plan, ctx.args.dryRun));
    if (ctx.args.dryRun) {
      ctx.output.result(result);
      return;
    }
    if (requested.length === 0 && !ctx.args.yes && !(await confirmRemoveAll(profileName, plan.length, ctx.json))) {
      ctx.output.result(result);
      return;
    }

    const provider = createProvider(profile, ctx.config);
    const s = spinner();
    for (const entry of selected) {
      s.start(`Stopping and removing ${entry.id}...`);
      try {
        await provider.remove([entry]);
      } catch (error) {
        s.stop(`${color.red("✗")} ${entry.id}`);
        throw error;
      }
      await rm(entry.directory, { force: true, recursive: true });
      await dropRunnerRecords(ctx.config, profileName, [entry.id]);
      result.removed.push(entry.id);
      s.stop(`${color.red("-")} ${entry.id}`);
    }

    log.info(`${color.green("Removed")} ${result.removed.length} runner(s).`);
    ctx.output.result(result);
  },
});

async function confirmRemoveAll(profile: string, count: number, json: boolean): Promise<boolean> {
  if (json || !hasTerminal()) {
    throw new UsageError(
      `Removing every runner of profile "${profile}" requires confirmation`,
      `Pass --yes to remove all ${count}, --dry-run to list them, or name the runner ids`,
    );
  }
  return confirm({
    initialValue: false,
    message: `Stop, deregister and delete all ${count} runner(s) of "${profile}"?`,
  });
}

function planText(plan: RemovalPlan[], dryRun: boolean): string {
  const verb = dryRun ? "would remove" : "remove";
  return plan
    .map(({ directory, id, registered }) => {
      const action = registered ? "stop, deregister from GitHub and delete" : "stop and delete";
      return `${color.red(verb)} ${id} · ${action} ${color.dim(directory)}`;
    })
    .join("\n");
}
