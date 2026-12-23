import { Exit } from "@r5n/cli-core";
import { createSisyphusConfig } from "../../commands/config";
import { Package, type ReleaseUnit } from "../../domain";
import type { ReleaseLedgerData, ReleaseLedgerPackage } from "../release-ledger";
import { WorkspaceScanner } from "../WorkspaceScanner";
import type { ReleaseSession } from "./session";

export function ledgerPackage(pkg: ReleaseLedgerPackage, unit?: ReleaseUnit): Package {
  return new Package({
    file: pkg.file,
    isPrivate: pkg.isPrivate,
    name: pkg.name,
    newVersion: pkg.newVersion,
    unit,
    version: pkg.oldVersion,
  });
}

export async function regroupReleaseUnits(session: ReleaseSession, data: ReleaseLedgerData): Promise<Package[]> {
  const config = createSisyphusConfig(session.config.path);
  const units = config.get("units") ?? {};
  const launcherFiles = new Set(Object.values(units).flatMap((unit) => unit.members.slice(-1)));
  const covered = (launcher: ReleaseLedgerPackage) => data.packages.filter((pkg) => pkg.releasedBy === launcher.name);
  const isLauncher = (pkg: ReleaseLedgerPackage) =>
    pkg.releasedBy === undefined && (covered(pkg).length > 0 || launcherFiles.has(pkg.file));

  const launchers = data.packages.filter(isLauncher);
  if (launchers.length === 0) return data.packages.map((pkg) => ledgerPackage(pkg));

  const { packages: workspace } = await WorkspaceScanner.scan({ single: config.get("single"), units });
  return data.packages
    .filter((pkg) => pkg.releasedBy === undefined)
    .map((pkg) => {
      if (!isLauncher(pkg)) return ledgerPackage(pkg);
      return ledgerPackage(pkg, requireRecordedUnit(data, [...covered(pkg), pkg], workspace.get(pkg.name)?.unit));
    });
}

function requireRecordedUnit(
  data: ReleaseLedgerData,
  recorded: readonly ReleaseLedgerPackage[],
  unit: ReleaseUnit | undefined,
): ReleaseUnit {
  const matches =
    unit !== undefined &&
    unit.members.length === recorded.length &&
    unit.members.every(
      (member, index) => member.name === recorded[index]?.name && member.file === recorded[index]?.file,
    );
  if (unit && matches) return unit;

  const launcher = recorded.at(-1)?.name ?? "unknown";
  throw new Exit(
    `Release ${data.id} records release unit ${launcher}, which .sisyphus/config.json at the release commit no longer declares with the same members`,
    "Restore units in .sisyphus/config.json, or run sis roll --abort if nothing external has started",
    1,
    { tag: "ReleaseUnitChanged" },
  );
}
