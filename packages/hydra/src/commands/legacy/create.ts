import { existsSync } from "node:fs";
import { join } from "node:path";
import { color, log, positionals, spinner } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { warnProfilesDeprecated } from "../../legacy/deprecation";
import { createProvider, RUNNER_FILE, readRunnerRegistration } from "../../providers";
import { recordRunner } from "../../runner-records";
import type { RunnerEntry } from "../../types";
import { parseRunnerCount, resolveProfile } from "../../utils";

export type CreateResult = { created: string[]; profile: string; version?: string };

export const legacyCreate = defineCommand({
  name: "create",
  description: "Download and register runners up to the profile's count",
  positionals: positionals({
    profile: { description: "Profile to use" },
    count: { description: "Runner count override" },
  }),
  json: true,
  examples: ["hydra legacy create", "hydra legacy create default 3"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const { name: profileName, profile } = resolveProfile(ctx.config, ctx.positionals.profile);
    const count = parseRunnerCount(ctx.positionals.count ?? profile.numberOfMachines);

    const entries: RunnerEntry[] = ctx.config.get("runners") ?? [];
    const existing = entries.filter((entry) => entry.profile === profileName);
    const toCreate = count - existing.length;

    if (toCreate <= 0) {
      log.warn(`Already have ${existing.length} runner(s) for profile "${profileName}". Nothing to create.`);
      ctx.output.result<CreateResult>({ created: [], profile: profileName });
      return;
    }

    const provider = createProvider(profile, ctx.config);
    const s = spinner();
    s.start("Downloading runner binary...");
    const { version } = await provider.download();
    s.stop(`Runner v${version} ready`);

    const existingIds = new Set(entries.map((entry) => entry.id));
    const created: string[] = [];
    let nextIndex = 1;

    while (created.length < toCreate) {
      const id = `${profile.name}-${nextIndex++}`;
      if (existingIds.has(id)) continue;

      const entry: RunnerEntry = {
        createdAt: new Date().toISOString(),
        directory: join(profile.directory, id),
        id,
        name: id,
        profile: profileName,
        provider: profile.provider,
        url: profile.url,
      };
      const directoryExisted = existsSync(entry.directory);
      s.start(`Registering ${id}...`);
      try {
        await provider.create([id]);
      } catch (error) {
        s.stop(`${color.red("✗")} ${id}`);
        throw error;
      } finally {
        if (!directoryExisted && existsSync(join(entry.directory, RUNNER_FILE))) {
          const { agentId } = await readRunnerRegistration(entry.directory);
          await recordRunner(ctx.config, agentId === undefined ? entry : { ...entry, agentId });
        }
      }
      created.push(id);
      s.stop(`${color.green("+")} ${id}`);
    }

    const isDefault = profileName === ctx.config.get("defaultProfile");
    const profileSuffix = isDefault ? "" : ` ${profileName}`;
    log.info(
      `${color.green("Created")} ${created.length} runner(s) for "${profileName}". Run ${color.green(`hydra legacy start${profileSuffix}`)} to start them.`,
    );
    ctx.output.result<CreateResult>({ created, profile: profileName, version });
  },
});
