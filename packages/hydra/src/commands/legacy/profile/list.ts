import { color, Exit, log, note } from "@r5n/cli-core";
import { defineCommand } from "../../../define-command";
import { warnProfilesDeprecated } from "../../../legacy/deprecation";
import { createProvider } from "../../../providers";

export type ProfileSummary = {
  default: boolean;
  labels?: string;
  name: string;
  namePrefix: string;
  numberOfMachines: number;
  os: string;
  provider: string;
  runners: number;
  running: number;
  url: string;
};

export const profileList = defineCommand({
  name: "list",
  description: "List profiles",
  json: true,
  examples: ["hydra legacy profile list --json"],
  run: async (ctx) => {
    warnProfilesDeprecated();
    const profiles = Object.entries(ctx.config.get("profiles"));
    if (profiles.length === 0) {
      throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
    }

    const entries = ctx.config.get("runners") ?? [];
    const defaultProfile = ctx.config.get("defaultProfile");
    const summaries: ProfileSummary[] = [];

    for (const [name, profile] of profiles) {
      const statuses = await createProvider(profile, ctx.config).list();
      const profileRunners = entries.filter((entry) => entry.profile === name);
      const runningIds = new Set(statuses.filter((runner) => runner.status === "running").map((runner) => runner.id));
      const summary: ProfileSummary = {
        default: name === defaultProfile,
        name,
        namePrefix: profile.name,
        numberOfMachines: profile.numberOfMachines,
        os: profile.os,
        provider: profile.provider,
        runners: profileRunners.length,
        running: profileRunners.filter((entry) => runningIds.has(entry.id)).length,
        url: profile.url,
        ...(profile.labels ? { labels: profile.labels } : {}),
      };
      summaries.push(summary);

      const lines = [
        `${color.dim("URL:")}      ${summary.url}`,
        `${color.dim("Provider:")} ${summary.provider}`,
        `${color.dim("OS:")}       ${summary.os}`,
        `${color.dim("Name:")}     ${summary.namePrefix}`,
        `${color.dim("Runners:")}  ${summary.runners}/${summary.numberOfMachines} created, ${color.green(`${summary.running} running`)}`,
        ...(summary.labels ? [`${color.dim("Labels:")}   ${summary.labels}`] : []),
      ];
      note(lines.join("\n"), summary.default ? `${name} ${color.dim("(default)")}` : name);
    }

    log.info(color.dim(`${profiles.length} profile(s)`));
    ctx.output.result({ defaultProfile, profiles: summaries });
  },
});
