import type { ConfigManager } from "@r5n/cli-core";
import { Exit, select } from "@r5n/cli-core";
import { fail, number } from "banditypes";
import { DEFAULT_PROFILE } from "./constants";
import type { HydraConfig, Profile } from "./types";

const RUNNER_COUNT_ERROR = "Runner count must be a positive safe integer";
export const runnerCountSchema = number().map((count) => (Number.isSafeInteger(count) && count > 0 ? count : fail()));

export function parseRunnerCount(value: unknown): number {
  try {
    return runnerCountSchema(typeof value === "string" ? Number(value) : value);
  } catch {
    throw new Exit(RUNNER_COUNT_ERROR);
  }
}

export function validateRunnerCount(value: string | undefined): string | undefined {
  try {
    parseRunnerCount(value);
    return undefined;
  } catch {
    return RUNNER_COUNT_ERROR;
  }
}

export function resolveRunnerIds(input: string[], available: string[]): string[] {
  if (input.length === 0) return available;

  for (const id of input) {
    if (!available.includes(id)) {
      throw new Exit(`Runner "${id}" not found`);
    }
  }

  return input;
}

export function resolveProfile(
  config: ConfigManager<HydraConfig>,
  positionalProfile?: string,
): { name: string; profile: Profile } {
  const profiles = config.get("profiles");

  if (Object.keys(profiles).length === 0) {
    throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
  }

  const name = positionalProfile ?? config.get("defaultProfile") ?? DEFAULT_PROFILE;
  const profile = Object.hasOwn(profiles, name) ? profiles[name] : undefined;

  if (!profile) {
    throw new Exit(`Profile "${name}" not found`);
  }

  return { name, profile };
}

export async function selectProfile(config: ConfigManager<HydraConfig>): Promise<string> {
  const profiles = config.get("profiles");
  const names = Object.keys(profiles);

  if (names.length === 0) {
    throw new Exit("No profiles configured", "Run hydra legacy init to set up a profile");
  }

  if (names.length === 1) return names[0] as string;

  return select({
    message: "Select profile",
    options: names.map((name) => ({ label: name, value: name, hint: profiles[name]?.url })),
  });
}
