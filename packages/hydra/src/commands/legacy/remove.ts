import { rm } from "node:fs/promises";
import { join } from "node:path";
import { color, Exit, log, multiselect, positionals, spinner, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import { createProvider } from "../../providers";
import { resolveProfile, resolveRunnerIds, selectProfile } from "../../utils";

const removePositionals = positionals({
  profile: { description: "Profile to use" },
  ids: { description: "Runner IDs (all by default)", variadic: true },
});

type RemoveCtx = Ctx<Record<string, never>, typeof removePositionals>;

export class LegacyRemoveCommand extends BaseCommand {
  name = "remove";
  description = "Deregister and delete runners";
  positionals = removePositionals;

  async execute(ctx: RemoveCtx) {
    warnProfilesDeprecated();
    validateKnownArgs(ctx.args, this.args, "Run 'hydra legacy remove --help' for supported options");
    const { name: profileName, profile } = ctx.interactive
      ? resolveProfile(ctx.config, await selectProfile(ctx.config))
      : resolveProfile(ctx.config, ctx.positionals.profile);

    const entries = ctx.config.get("runners") ?? [];
    const profileEntries = entries.filter((e) => e.profile === profileName);
    if (profileEntries.length === 0) {
      throw new Exit(`No runners found for profile "${profileName}"`, "Run hydra legacy create to provision runners");
    }

    const ids = ctx.interactive
      ? await this.promptRunnerSelection(profileEntries.map((e) => e.id))
      : resolveRunnerIds(
          ctx.positionals.ids ?? [],
          profileEntries.map((e) => e.id),
        );

    const provider = createProvider(profile, ctx.config);
    const s = spinner();

    for (const id of ids) {
      s.start(`Stopping and removing ${id}...`);
      await provider.remove([id]);
      await rm(join(profile.directory, id), { force: true, recursive: true });
      ctx.config.set(
        "runners",
        (ctx.config.get("runners") ?? []).filter((entry) => entry.id !== id),
      );
      s.stop(`${color.red("-")} ${id}`);
    }

    log.info(`${color.green("Removed")} ${ids.length} runner(s).`);
  }

  private async promptRunnerSelection(ids: string[]): Promise<string[]> {
    return multiselect({
      message: "Select runners to remove",
      options: ids.map((id) => ({ label: id, value: id })),
      required: true,
    });
  }
}
