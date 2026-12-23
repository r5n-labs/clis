import type { ReleaseUnitPrebuiltConfig, ReleaseUnitVersionFile } from "../types";

export type ReleaseUnitMember = { name: string; file: string; isPrivate: boolean };

export type ReleaseUnit = {
  id: string;
  root: string;
  members: readonly ReleaseUnitMember[];
  versionFiles: readonly ReleaseUnitVersionFile[];
  prebuilt: ReleaseUnitPrebuiltConfig;
};

const RECURSIVE_SUFFIX = "/**";

export function prebuiltOutputs(prebuilt: ReleaseUnitPrebuiltConfig): string[] {
  return prebuilt.outputs ?? [`${prebuilt.tarballs}${RECURSIVE_SUFFIX}`];
}

export function unitLauncher(unit: ReleaseUnit): ReleaseUnitMember {
  const launcher = unit.members.at(-1);
  if (!launcher) throw new Error(`Release unit ${unit.id} has no members`);
  return launcher;
}
