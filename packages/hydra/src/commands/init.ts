import { mkdir } from "node:fs/promises";
import { args, Cancel, color, confirm, Exit, group, note, positionals, text, UsageError } from "@r5n/cli-core";
import { CLI_BIN, INIT_PROFILE, RESERVED_PROFILE_NAMES } from "../constants";
import { defineCommand } from "../define-command";
import { homeOf, type StatePaths, statePaths } from "../home";
import { newProfileJobHooks, parseGitHubUrl } from "../providers";
import type { Os, Profile } from "../types";
import { parseRunnerCount, parseRunnerNamePrefix, validateRunnerCount, validateRunnerNamePrefix } from "../utils";

const DEFAULT_RUNNER_COUNT = 1;
const DEFAULT_NAME_PREFIX = "runner";
const PRIVATE_DIRECTORY_MODE = 0o700;
const URL_FORMAT = "https://github.com/<owner>/<repo> or https://github.com/<org>";

type InitResult = { created: boolean; profile: string; settings: Profile };

export const init = defineCommand({
  name: "init",
  description: "Set up a runner profile",
  args: args({
    force: { alias: "f", default: false, description: "Overwrite an existing profile", type: "boolean" },
    labels: { alias: "l", description: "Set comma-separated runner labels", type: "string" },
    name: {
      alias: "n",
      description: "Set the runner name prefix",
      displayDefault: DEFAULT_NAME_PREFIX,
      type: "string",
    },
    profile: { alias: "p", description: "Set the profile name", displayDefault: INIT_PROFILE, type: "string" },
    runners: { alias: "c", description: "Set the runner count", displayDefault: "1", type: "number" },
  }),
  positionals: positionals({ url: { description: "GitHub repository or organisation URL" } }),
  prompts: true,
  json: true,
  examples: ["hydra init https://github.com/owner/repo -c 2", "hydra init https://github.com/org --profile org"],
  run: async (ctx) => {
    const profileName = ctx.interactive
      ? await text({ initialValue: ctx.args.profile ?? INIT_PROFILE, message: "Profile name", validate: nameProblem })
      : parseProfileName(ctx.args.profile ?? INIT_PROFILE);
    const os = hostOs();

    const isNewInit = !ctx.config.exists();
    const existing = isNewInit ? undefined : ownProfile(ctx.config.get("profiles"), profileName);
    if (existing && !ctx.args.force) {
      if (!ctx.interactive) {
        throw new Exit(`Profile "${profileName}" already exists. Use --force to overwrite.`);
      }
      const overwrite = await confirm({
        initialValue: false,
        message: `Profile "${profileName}" already exists. Overwrite?`,
      });
      if (!overwrite) return;
    }

    const paths = statePaths(homeOf(ctx.config));
    const directory = existing?.directory ?? paths.runners;
    const profile = ctx.interactive
      ? await runInitForm(directory, os)
      : profileFromArgs(ctx.positionals.url, ctx.args, directory, os);
    await ensureDirectories(paths);
    const profiles = { ...(isNewInit ? {} : ctx.config.get("profiles")), [profileName]: profile };

    ctx.config.set("profiles", profiles);
    if (!ctx.config.get("defaultProfile")) {
      ctx.config.set("defaultProfile", profileName);
    }

    note(
      [
        `${color.dim("Profile:")} ${profileName}`,
        `${color.dim("URL:")} ${profile.url}`,
        `${color.dim("Runners:")} ${profile.numberOfMachines}`,
        `${color.dim("Name:")} ${profile.name}`,
        profile.labels ? `${color.dim("Labels:")} ${profile.labels}` : "",
        "",
        `Run ${color.green(`${CLI_BIN} start${profileName !== ctx.config.get("defaultProfile") ? ` ${profileName}` : ""} --create`)} to provision and start runners.`,
      ]
        .filter(Boolean)
        .join("\n"),
      color.green(isNewInit ? "Hydra initialized" : `Profile "${profileName}" added`),
    );
    ctx.output.result<InitResult>({ created: isNewInit, profile: profileName, settings: profile });
  },
});

type InitArgs = { labels?: string; name?: string; runners?: number };

function ownProfile(profiles: Record<string, Profile>, name: string): Profile | undefined {
  return Object.hasOwn(profiles, name) ? profiles[name] : undefined;
}

function nameProblem(value: string | undefined): string | undefined {
  if (!value?.trim()) return "Profile name is required";
  if (!RESERVED_PROFILE_NAMES.includes(value)) return undefined;
  return `The profile name "${value}" is reserved: hydra profile ${value} names a removed command`;
}

function parseProfileName(value: string): string {
  const problem = nameProblem(value);
  if (problem) throw new UsageError(problem, `Pass --profile <name> other than ${RESERVED_PROFILE_NAMES.join(", ")}`);
  return value;
}

async function ensureDirectories(paths: StatePaths): Promise<void> {
  await mkdir(paths.home, { mode: PRIVATE_DIRECTORY_MODE, recursive: true });
  await mkdir(paths.shared, { recursive: true });
  await mkdir(paths.runners, { recursive: true });
}

async function runInitForm(directory: string, os: Os): Promise<Profile> {
  const values = await group(
    {
      url: () =>
        text({
          message: "GitHub repository or organisation URL",
          placeholder: "https://github.com/owner/repo",
          validate: (value): string | undefined => {
            if (!value) return "URL is required";
            try {
              parseGitHubUrl(value);
            } catch {
              return `Must be a GitHub repository or organisation URL (${URL_FORMAT})`;
            }
            return undefined;
          },
        }),
      name: () =>
        text({
          initialValue: DEFAULT_NAME_PREFIX,
          message: "Base name for runners",
          placeholder: DEFAULT_NAME_PREFIX,
          validate: validateRunnerNamePrefix,
        }),
      runners: () =>
        text({
          initialValue: String(DEFAULT_RUNNER_COUNT),
          message: "Number of runners",
          placeholder: "1",
          validate: validateRunnerCount,
        }),
      labels: () =>
        text({ message: "Additional labels (comma-separated, optional)", placeholder: "self-hosted,macOS,ARM64" }),
    },
    {
      onCancel: () => {
        throw new Cancel();
      },
    },
  );

  return newProfile(directory, os, {
    labels: values.labels || undefined,
    name: values.name,
    numberOfMachines: parseRunnerCount(values.runners),
    url: values.url,
  });
}

function profileFromArgs(url: string | undefined, values: InitArgs, directory: string, os: Os): Profile {
  if (!url) throw new UsageError("URL is required", "Usage: hydra init <url>");
  validateUrl(url);

  return newProfile(directory, os, {
    labels: values.labels,
    name: parseRunnerNamePrefix(values.name ?? DEFAULT_NAME_PREFIX),
    numberOfMachines: parseRunnerCount(values.runners ?? DEFAULT_RUNNER_COUNT),
    url,
  });
}

function newProfile(
  directory: string,
  os: Os,
  values: { labels: string | undefined; name: string; numberOfMachines: number; url: string },
): Profile {
  return {
    directory,
    jobHooks: newProfileJobHooks(),
    labels: values.labels,
    name: values.name,
    numberOfMachines: values.numberOfMachines,
    os,
    provider: "github",
    url: values.url,
  };
}

function validateUrl(url: string): void {
  try {
    parseGitHubUrl(url);
  } catch (error) {
    throw new UsageError(
      error instanceof Error ? error.message : `Invalid GitHub URL: ${url}`,
      `Expected ${URL_FORMAT}`,
    );
  }
}

const HOST_OS: Partial<Record<NodeJS.Platform, Os>> = { darwin: "osx", linux: "linux" };

function hostOs(): Os {
  const os = HOST_OS[process.platform];
  if (os) return os;
  throw new Exit(
    `Hydra runs runners on macOS and Linux, not on ${process.platform}`,
    "Run hydra on a macOS or Linux host",
    undefined,
    { tag: "PlatformUnsupported" },
  );
}
