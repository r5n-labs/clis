import { color } from "@r5n/cli-core";

export enum BumpType {
  Major = "major",
  Minor = "minor",
  Patch = "patch",
  Dependency = "dependency",
  Snapshot = "snapshot",
}

export const BUMP_EMOJI: Record<BumpType, string> = {
  [BumpType.Major]: "🚨",
  [BumpType.Minor]: "✨",
  [BumpType.Patch]: "🐛",
  [BumpType.Dependency]: "📦",
  [BumpType.Snapshot]: "📸",
};

export const BUMP_COLORS: Record<BumpType, (s: string) => string> = {
  [BumpType.Major]: color.red,
  [BumpType.Minor]: color.yellow,
  [BumpType.Patch]: color.green,
  [BumpType.Dependency]: color.blue,
  [BumpType.Snapshot]: color.magenta,
};

export const BUMP_ORDER = [
  BumpType.Major,
  BumpType.Minor,
  BumpType.Patch,
  BumpType.Dependency,
  BumpType.Snapshot,
] as const;

export function higherBump(a: BumpType, b: BumpType): BumpType {
  return BUMP_ORDER.indexOf(a) <= BUMP_ORDER.indexOf(b) ? a : b;
}
