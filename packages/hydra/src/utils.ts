import type { ConfigManager } from "@r5n/cli-core";
import { Exit, UsageError } from "@r5n/cli-core";
import { DEFAULT_PROFILE } from "./constants";
import { positiveInteger } from "./schema";
import type { HydraConfig, Profile } from "./types";

const RUNNER_COUNT_ERROR = "Runner count must be a positive safe integer";
const RUNNER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const RUNNER_NAME_ERROR =
  "Runner name prefix must start with a letter or digit and use only letters, digits, '.', '_' and '-'";

export function parseRunnerCount(value: unknown): number {
  try {
    return positiveInteger(typeof value === "string" ? Number(value) : value);
  } catch {
    throw new UsageError(RUNNER_COUNT_ERROR);
  }
}

export function validateRunnerNamePrefix(value: string | undefined): string | undefined {
  return value !== undefined && RUNNER_NAME_PATTERN.test(value) ? undefined : RUNNER_NAME_ERROR;
}

export function parseRunnerNamePrefix(value: string): string {
  const problem = validateRunnerNamePrefix(value);
  if (problem) throw new UsageError(problem, `Got ${JSON.stringify(value)}`);
  return value;
}

export function validateRunnerCount(value: string | undefined): string | undefined {
  try {
    parseRunnerCount(value);
    return undefined;
  } catch {
    return RUNNER_COUNT_ERROR;
  }
}

export function resolveRunnerIds(input: readonly string[], available: readonly string[]): string[] {
  if (input.length === 0) return [...available];

  const unknown = input.find((id) => !available.includes(id));
  if (unknown !== undefined) throw new Exit(`Runner "${unknown}" not found`, `Known runners: ${available.join(", ")}`);
  return [...new Set(input)];
}

export function requireProfiles(config: ConfigManager<HydraConfig>): HydraConfig["profiles"] {
  const profiles = config.get("profiles");
  if (Object.keys(profiles).length === 0) {
    throw new Exit("No profiles configured", "Run hydra init to set up a profile");
  }
  return profiles;
}

export function resolveProfile(
  config: ConfigManager<HydraConfig>,
  positionalProfile?: string,
): { name: string; profile: Profile } {
  const profiles = requireProfiles(config);

  const name = positionalProfile ?? config.get("defaultProfile") ?? DEFAULT_PROFILE;
  const profile = Object.hasOwn(profiles, name) ? profiles[name] : undefined;

  if (!profile) throw new Exit(`Profile "${name}" not found`, `Known profiles: ${Object.keys(profiles).join(", ")}`);

  return { name, profile };
}
