import type { ReleaseUnitPrebuiltConfig, ReleaseUnitVersionFile } from "../types";

export type ReleaseUnitMember = { name: string; file: string; isPrivate: boolean };

export type ReleaseUnit = {
  id: string;
  root: string;
  members: readonly ReleaseUnitMember[];
  versionFiles: readonly ReleaseUnitVersionFile[];
  prebuilt: ReleaseUnitPrebuiltConfig;
};

export function unitLauncher(unit: ReleaseUnit): ReleaseUnitMember {
  const launcher = unit.members.at(-1);
  if (!launcher) throw new Error(`Release unit ${unit.id} has no members`);
  return launcher;
}
