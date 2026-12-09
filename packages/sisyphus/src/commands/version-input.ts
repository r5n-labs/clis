import { UsageError } from "@r5n/cli-core";
import { BumpType } from "../domain";

export type ManualBump = BumpType.Major | BumpType.Minor | BumpType.Patch;

const MANUAL_BUMPS: ReadonlySet<string> = new Set([BumpType.Major, BumpType.Minor, BumpType.Patch]);

export function normaliseNonEmpty(value: string | undefined, label: string): string | undefined {
  if (value === undefined) return undefined;

  const normalised = value.trim();
  if (!normalised) throw new UsageError(`${label} cannot be empty`);
  return normalised;
}

export function parsePackageList(value: string | undefined, flag: string): string[] {
  if (value === undefined) return [];

  const packageNames = value.split(",").map((name) => name.trim());
  if (packageNames.some((name) => !name)) {
    throw new UsageError(`${flag} must contain one or more non-empty package names`);
  }

  return [...new Set(packageNames)];
}

export function isManualBump(value: string): value is ManualBump {
  return MANUAL_BUMPS.has(value);
}

export function parseBump(value: string | undefined): ManualBump | undefined {
  const bump = normaliseNonEmpty(value, "--bump");
  if (bump === undefined || isManualBump(bump)) return bump;
  throw new UsageError(`Invalid bump type "${bump}"`, "Use major, minor, or patch");
}
