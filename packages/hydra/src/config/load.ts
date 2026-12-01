import { isAbsolute } from "node:path";
import { ConfigManager, Exit } from "@r5n/cli-core";
import { array, boolean, enums, fail, number, string } from "banditypes";
import { DEFAULT_CONFIG } from "../constants";
import { HOME_FLAG, resolveStatePath, statePaths } from "../home";
import type { HydraConfig, Profile, RunnerEntry } from "../types";
import { runnerCountSchema } from "../utils";
import { parseAlerts } from "./alert-schema";
import { asFields, onlyKeys, optional, required } from "./fields";
import { parseFleet, parsePools } from "./pool-schema";

const nonEmptyString = string().map((value) => (value.trim().length > 0 ? value : fail()));
const UNSAFE_SEGMENT = /[/\\\0]/;
const DOT_SEGMENTS: ReadonlySet<string> = new Set([".", ".."]);
const pathSegment = nonEmptyString.map((value) =>
  UNSAFE_SEGMENT.test(value) || DOT_SEGMENTS.has(value) ? fail() : value,
);
const osSchema = enums(["osx", "linux", "windows"] as const);
const providerSchema = enums(["github", "gitlab"] as const);
const targetsSchema = array(enums(["logs", "work", "shared"] as const));
const credentialsModeSchema = enums(["app", "gh"] as const);
const positiveIdSchema = number().map((value) => (Number.isSafeInteger(value) && value > 0 ? value : fail()));
const absolutePathSchema = string().map((value) => (isAbsolute(value) ? value : fail()));
const CREDENTIAL_KEYS: Record<"app" | "gh", readonly string[]> = {
  app: ["mode", "appId", "installationId", "privateKeyPath"],
  gh: ["mode"],
};

export function loadConfig(home: string): ConfigManager<HydraConfig> {
  return new ConfigManager<HydraConfig>(statePaths(home).config, DEFAULT_CONFIG, {
    parse: (config) => parseConfig(config, home),
    strict: true,
  });
}

export function configFailure(config: ConfigManager<HydraConfig>): Exit | undefined {
  if (!config.failure) return undefined;
  return new Exit(
    config.failure.message,
    `Repair ${config.path} or select another home with ${HOME_FLAG}; hydra doctor lists the homes it finds`,
  );
}

function parseConfig(config: HydraConfig, home: string): HydraConfig {
  const fields = asFields(config, "the config");
  optional(fields.defaultProfile, string(), "defaultProfile", "a string");
  parseCleanup(fields.cleanup);
  parseCredentials(fields.credentials);
  parseAlerts(fields.alerts);
  const fleet = parseFleet(fields.fleet);
  parsePools(fields.pools, fleet);

  const profiles = Object.fromEntries(
    Object.entries(asFields(fields.profiles, "profiles")).map(([name, profile]) => [
      name,
      parseProfile(profile, `profiles.${name}`, home),
    ]),
  );
  const runners = fields.runners === undefined ? undefined : parseRunners(fields.runners, home);

  return { ...config, profiles, ...(runners ? { runners } : {}) };
}

function parseProfile(value: unknown, label: string, home: string): Profile {
  const profile = asFields(value, label);
  required(profile.url, nonEmptyString, `${label}.url`, "a URL");
  required(profile.name, pathSegment, `${label}.name`, "a runner name prefix without path separators");
  required(profile.directory, nonEmptyString, `${label}.directory`, "a directory");
  required(profile.os, osSchema, `${label}.os`, "osx, linux or windows");
  required(profile.provider, providerSchema, `${label}.provider`, "github or gitlab");
  optional(profile.labels, string(), `${label}.labels`, "a comma-separated string");
  optional(profile.runnerGroup, string(), `${label}.runnerGroup`, "a string");
  optional(profile.numberOfMachines, runnerCountSchema, `${label}.numberOfMachines`, "a positive safe integer");
  optional(profile.overwrite, boolean(), `${label}.overwrite`, "a boolean");
  optional(profile.run, boolean(), `${label}.run`, "a boolean");
  if (profile.jobHooks !== undefined) asFields(profile.jobHooks, `${label}.jobHooks`);

  const typed = value as Profile;
  return { ...typed, directory: resolveStatePath(home, typed.directory) };
}

function parseRunners(value: unknown, home: string): RunnerEntry[] {
  if (!Array.isArray(value)) throw new Error("runners must be a list");

  return value.map((item, index) => {
    const label = `runners[${index}]`;
    const entry = asFields(item, label);
    required(entry.id, pathSegment, `${label}.id`, "a runner id without path separators");
    required(entry.profile, nonEmptyString, `${label}.profile`, "a profile name");
    required(entry.directory, nonEmptyString, `${label}.directory`, "a directory");
    for (const key of ["name", "url", "createdAt"] as const) {
      optional(entry[key], string(), `${label}.${key}`, "a string");
    }
    optional(entry.provider, providerSchema, `${label}.provider`, "github or gitlab");
    optional(entry.agentId, positiveIdSchema, `${label}.agentId`, "a positive GitHub runner id");

    const typed = item as RunnerEntry;
    return { ...typed, directory: resolveStatePath(home, typed.directory) };
  });
}

function parseCleanup(value: unknown): void {
  if (value === undefined) return;
  const cleanup = asFields(value, "cleanup");
  optional(cleanup.auto, boolean(), "cleanup.auto", "a boolean");
  optional(cleanup.intervalHours, number(), "cleanup.intervalHours", "a number of hours");
  optional(cleanup.olderThanDays, number(), "cleanup.olderThanDays", "a number of days");
  optional(cleanup.targets, targetsSchema, "cleanup.targets", "a list of logs, work and shared");
  optional(cleanup.lastRun, string(), "cleanup.lastRun", "a timestamp");
}

function parseCredentials(value: unknown): void {
  if (value === undefined) return;
  const credentials = asFields(value, "credentials");
  required(credentials.mode, credentialsModeSchema, "credentials.mode", "app or gh");
  const mode = credentials.mode as "app" | "gh";
  onlyKeys(credentials, CREDENTIAL_KEYS[mode], "credentials", `the ${mode} mode`);
  if (mode === "gh") return;

  required(credentials.appId, positiveIdSchema, "credentials.appId", "a GitHub App id");
  required(credentials.installationId, positiveIdSchema, "credentials.installationId", "an installation id");
  required(credentials.privateKeyPath, absolutePathSchema, "credentials.privateKeyPath", "an absolute path");
}
