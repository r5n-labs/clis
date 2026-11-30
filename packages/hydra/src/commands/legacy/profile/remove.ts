import { rm } from "node:fs/promises";
import { args, color, confirm, log, positionals, spinner, UsageError } from "@r5n/cli-core";
import { hasTerminal } from "../../../consent";
import { defineCommand } from "../../../define-command";
import { warnProfilesDeprecated } from "../../../legacy/deprecation";
import { createProvider } from "../../../providers";
import { assertRecordedDirectory, dropRunnerRecords } from "../../../runner-records";
import { resolveProfile } from "../../../utils";

export const profileRemove = defineCommand({
  name: "remove",
  description: "Delete a profile and its runners",
  args: args({
    yes: {
      alias: "y",
      default: false,
      description: "Remove its runners without a confirmation prompt",
      type: "boolean",
    },
  }),
  positionals: positionals({ name: { description: "Profile name to remove", required: true } }),
  json: true,
  examples: ["hydra legacy profile remove org --yes"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const profileName = ctx.positionals.name;
    const { profile } = resolveProfile(ctx.config, profileName);
    const profileRunners = (ctx.config.get("runners") ?? []).filter((entry) => entry.profile === profileName);
    for (const entry of profileRunners) assertRecordedDirectory(profile, entry);

    if (profileRunners.length > 0 && !ctx.args.yes) {
      if (ctx.json || !hasTerminal()) {
        throw new UsageError(
          "Runner removal requires confirmation",
          "Pass --yes to remove the profile and its runners without a prompt",
        );
      }
      const proceed = await confirm({
        initialValue: false,
        message: `This will stop and remove ${profileRunners.length} runner(s). Continue?`,
      });
      if (!proceed) {
        ctx.output.result({ profile: profileName, removed: false, runners: [] });
        return;
      }
    }

    const provider = createProvider(profile, ctx.config);
    const s = spinner();
    for (const entry of profileRunners) {
      s.start(`Stopping and removing ${entry.id}...`);
      try {
        await provider.remove([entry]);
      } catch (error) {
        s.stop(`${color.red("✗")} ${entry.id}`);
        throw error;
      }
      await rm(entry.directory, { force: true, recursive: true });
      await dropRunnerRecords(ctx.config, profileName, [entry.id]);
      s.stop(`${color.red("-")} ${entry.id}`);
    }

    const { [profileName]: _, ...remaining } = ctx.config.get("profiles");
    ctx.config.set("profiles", remaining);
    if (ctx.config.get("defaultProfile") === profileName) {
      ctx.config.set("defaultProfile", Object.keys(remaining)[0]);
    }

    log.info(`${color.green("Removed")} profile "${profileName}".`);
    ctx.output.result({ profile: profileName, removed: true, runners: profileRunners.map((entry) => entry.id) });
  },
});
