import { rm } from "node:fs/promises";
import { args, color, log, note, positionals, spinner, UsageError } from "@r5n/cli-core";
import { consented } from "../../consent";
import { defineCommand, type HydraContext } from "../../define-command";
import { createProvider } from "../../providers";
import { assertRecordedDirectory, dropRunnerRecords, setDesiredState } from "../../runner-records";
import type { Profile } from "../../types";
import { requireProfiles, resolveProfile } from "../../utils";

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

export type ProfileListResult = { defaultProfile?: string; profiles: ProfileSummary[] };

export type ProfileDefaultResult = { changed: boolean; defaultProfile: string };

export type ProfileRemoveResult = { profile: string; removed: boolean; runners: string[] };

const profileArgs = args({
  default: { default: false, description: "Make the named profile the default", type: "boolean" },
  remove: { default: false, description: "Delete the named profile and its runners", type: "boolean" },
  yes: { alias: "y", default: false, description: "With --remove, go ahead without a prompt", type: "boolean" },
});

const profilePositionals = positionals({ name: { description: "Profile to show, make the default or remove" } });

type ProfileContext = HydraContext<typeof profileArgs, typeof profilePositionals>;

const PROFILE_HINT = 'Run "hydra profile --help" for usage.';

export const profile = defineCommand({
  name: "profile",
  description: "List the profiles, show one, make one the default or remove one",
  tier: "advanced",
  args: profileArgs,
  positionals: profilePositionals,
  json: true,
  examples: ["hydra profile", "hydra profile org --json", "hydra profile org --default", "hydra profile org --remove"],
  run: async (ctx) => {
    const name = checkMode(ctx);
    if (name !== undefined && ctx.args.default) return setDefault(ctx, name);
    if (name !== undefined && ctx.args.remove) return removeProfile(ctx, name);
    return listProfiles(ctx, name);
  },
});

function checkMode({ args, positionals }: ProfileContext): string | undefined {
  const { name } = positionals;
  if (args.default && args.remove) throw new UsageError("Pass either --default or --remove, not both", PROFILE_HINT);
  if (args.yes && !args.remove) throw new UsageError("--yes needs --remove", PROFILE_HINT);
  const mode = args.default ? "--default" : args.remove ? "--remove" : undefined;
  if (mode && name === undefined)
    throw new UsageError(`${mode} needs a profile name`, `Use hydra profile <name> ${mode}`);
  return name;
}

async function listProfiles(ctx: ProfileContext, only: string | undefined): Promise<void> {
  const profiles: [string, Profile][] =
    only === undefined
      ? Object.entries(requireProfiles(ctx.config))
      : [[only, resolveProfile(ctx.config, only).profile]];
  const entries = ctx.config.get("runners") ?? [];
  const defaultProfile = ctx.config.get("defaultProfile");
  const summaries: ProfileSummary[] = [];

  for (const [name, profile] of profiles) {
    const statuses = await createProvider(profile, ctx.config).list();
    const own = entries.filter((entry) => entry.profile === name);
    const runningIds = new Set(statuses.filter((runner) => runner.status === "running").map((runner) => runner.id));
    summaries.push({
      default: name === defaultProfile,
      name,
      namePrefix: profile.name,
      numberOfMachines: profile.numberOfMachines,
      os: profile.os,
      provider: profile.provider,
      runners: own.length,
      running: own.filter((entry) => runningIds.has(entry.id)).length,
      url: profile.url,
      ...(profile.labels ? { labels: profile.labels } : {}),
    });
  }

  if (!ctx.json) {
    for (const summary of summaries) note(summaryLines(summary), summaryTitle(summary));
    if (only === undefined) log.info(color.dim(`${summaries.length} profile(s)`));
  }
  ctx.output.result<ProfileListResult>({ defaultProfile, profiles: summaries });
}

function summaryTitle(summary: ProfileSummary): string {
  return summary.default ? `${summary.name} ${color.dim("(default)")}` : summary.name;
}

function summaryLines(summary: ProfileSummary): string {
  return [
    `${color.dim("URL:")}      ${summary.url}`,
    `${color.dim("Provider:")} ${summary.provider}`,
    `${color.dim("OS:")}       ${summary.os}`,
    `${color.dim("Name:")}     ${summary.namePrefix}`,
    `${color.dim("Runners:")}  ${summary.runners}/${summary.numberOfMachines} created, ${color.green(`${summary.running} running`)}`,
    ...(summary.labels ? [`${color.dim("Labels:")}   ${summary.labels}`] : []),
  ].join("\n");
}

function setDefault(ctx: ProfileContext, profileName: string): void {
  const { name } = resolveProfile(ctx.config, profileName);
  const changed = ctx.config.get("defaultProfile") !== name;
  if (changed) ctx.config.set("defaultProfile", name);
  if (!ctx.json) {
    log.info(
      changed ? `${color.green("Default profile set to")} "${name}".` : `"${name}" is already the default profile.`,
    );
  }
  ctx.output.result<ProfileDefaultResult>({ changed, defaultProfile: name });
}

async function removeProfile(ctx: ProfileContext, profileName: string): Promise<void> {
  const { profile } = resolveProfile(ctx.config, profileName);
  const own = (ctx.config.get("runners") ?? []).filter((entry) => entry.profile === profileName);
  for (const entry of own) assertRecordedDirectory(profile, entry);

  const declined =
    own.length > 0 &&
    !(await consented(
      ctx,
      `This will stop and remove ${own.length} runner(s). Continue?`,
      "Runner removal requires confirmation",
      `Pass --yes to remove the profile and its runners without a prompt: hydra profile --remove ${profileName} --yes`,
    ));
  if (declined) {
    ctx.output.result<ProfileRemoveResult>({ profile: profileName, removed: false, runners: [] });
    return;
  }

  const provider = createProvider(profile, ctx.config);
  const s = spinner();
  for (const entry of own) {
    s.start(`Stopping and removing ${entry.id}...`);
    try {
      await setDesiredState(ctx.config, profileName, [entry.id], "stopped");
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
  if (ctx.config.get("defaultProfile") === profileName) ctx.config.set("defaultProfile", Object.keys(remaining)[0]);

  if (!ctx.json) log.info(`${color.green("Removed")} profile "${profileName}".`);
  ctx.output.result<ProfileRemoveResult>({
    profile: profileName,
    removed: true,
    runners: own.map((entry) => entry.id),
  });
}
