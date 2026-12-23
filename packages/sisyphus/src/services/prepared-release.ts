import { type ConfigManager, Exit, errorMessage, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import { BumpType, Package, Stone } from "../domain";
import type { CurrentRelease, PackageRelease, SisyphusConfig } from "../types";
import { dependentsOptions } from "./dependency-graph";
import { getReleaseMetadataPaths, hashReleasePlan, hashReleaseSource } from "./ReleaseSource";
import { findUnitVersionProblems, formatUnitVersionProblems } from "./release-unit-version";
import { StoneManager } from "./StoneManager";
import { WorkspaceScanner } from "./WorkspaceScanner";

export const RELEASE_NOT_PREPARED_TAG = "ReleaseNotPrepared";
export const RELEASE_SOURCE_CHANGED_TAG = "ReleaseSourceChanged";
export const RELEASE_PLAN_CHANGED_TAG = "ReleasePlanChanged";
export const RELEASE_VERSION_MISMATCH_TAG = "ReleaseVersionMismatch";

export const STALE_RELEASE_TAGS = [
  RELEASE_SOURCE_CHANGED_TAG,
  RELEASE_PLAN_CHANGED_TAG,
  RELEASE_VERSION_MISMATCH_TAG,
] as const;

export type StaleReleaseTag = (typeof STALE_RELEASE_TAGS)[number];

type PreparedReleaseTag = StaleReleaseTag | typeof RELEASE_NOT_PREPARED_TAG;

export type PreparedRelease = { currentRelease: CurrentRelease; stones: Stone[]; packages: Package[] };

const SNAPSHOT_DATE_SUFFIX = /\d{14}$/;
const RECREATE_HINT = "Recreate the release PR before publishing";
const SOURCE_CHANGED_HINT = `The base branch moved after the release PR was cut, so this release can never be published; the next \`${CLI_BIN} roll --pr\` on the base branch carries its stones into a new release PR`;
const STALE_TAGS: ReadonlySet<string> = new Set(STALE_RELEASE_TAGS);

export function isStaleReleaseError(error: unknown): error is Exit & { _tag: StaleReleaseTag } {
  return error instanceof Exit && STALE_TAGS.has(error._tag);
}

export async function loadPreparedRelease(config: ConfigManager<SisyphusConfig>): Promise<PreparedRelease> {
  const currentRelease = config.get("currentRelease");
  if (!currentRelease) {
    throw refusal(
      RELEASE_NOT_PREPARED_TAG,
      "No currentRelease found in config",
      `Run \`${CLI_BIN} roll --pr\` first to prepare a release`,
    );
  }

  const sourceHash = await hashReleaseSource(...getReleaseMetadataPaths(config));
  if (sourceHash !== currentRelease.sourceHash) {
    throw refusal(
      RELEASE_SOURCE_CHANGED_TAG,
      "Current checkout does not match the prepared release source",
      SOURCE_CHANGED_HINT,
    );
  }

  const stones = await new StoneManager(config)
    .getReleasedStones(currentRelease.timestamp, currentRelease.stoneIds)
    .catch((error: unknown) => {
      throw refusal(RELEASE_PLAN_CHANGED_TAG, errorMessage(error), RECREATE_HINT, error);
    });
  if (stones.length === 0) {
    throw refusal(RELEASE_PLAN_CHANGED_TAG, "No archived stones found for currentRelease", RECREATE_HINT);
  }
  const planHash = hashReleasePlan(
    {
      packages: currentRelease.packages,
      sourceHash: currentRelease.sourceHash,
      stoneIds: currentRelease.stoneIds,
      timestamp: currentRelease.timestamp,
    },
    stones.map((stone) => stone.toJson()),
  );
  if (planHash !== currentRelease.planHash) {
    throw refusal(RELEASE_PLAN_CHANGED_TAG, "Prepared release plan has changed", RECREATE_HINT);
  }

  const packageEntries = Object.entries(currentRelease.packages);
  if (packageEntries.length === 0) {
    throw refusal(RELEASE_NOT_PREPARED_TAG, "No packages in currentRelease", "The release config appears to be empty");
  }

  const { packages: workspace } = await WorkspaceScanner.scan({
    single: config.get("single"),
    units: config.get("units"),
  });
  const packages = packageEntries.map(([name, release]) => preparedPackage(workspace, name, release));
  for (const pkg of packages) await assertPreparedUnit(pkg);
  validateArchivedPackagePlan(config, stones, currentRelease.packages, packages);

  return { currentRelease, packages, stones };
}

function preparedPackage(
  workspace: ReadonlyMap<string, Package>,
  name: string,
  { oldVersion, newVersion }: PackageRelease,
): Package {
  const pkg = workspace.get(name);
  if (!pkg) {
    throw refusal(RELEASE_VERSION_MISMATCH_TAG, `Package ${name} from currentRelease is missing from the workspace`);
  }
  if (!pkg.unit && pkg.version !== newVersion) {
    throw refusal(
      RELEASE_VERSION_MISMATCH_TAG,
      `Package ${name} is at ${pkg.version}, but currentRelease expects ${newVersion}`,
      "Check out the exact release commit before publishing",
    );
  }
  return pkg.withVersions(oldVersion, newVersion);
}

async function assertPreparedUnit(pkg: Package): Promise<void> {
  if (!pkg.unit || !pkg.newVersion) return;
  const problems = await findUnitVersionProblems(pkg.unit, pkg.newVersion);
  if (problems.length === 0) return;
  throw refusal(
    RELEASE_VERSION_MISMATCH_TAG,
    `Release unit ${pkg.unit.id} is not at ${pkg.newVersion}: ${formatUnitVersionProblems(problems)}`,
    "Check out the exact release commit before publishing",
  );
}

function validateArchivedPackagePlan(
  config: ConfigManager<SisyphusConfig>,
  stones: Stone[],
  releases: Record<string, PackageRelease>,
  packages: Package[],
): void {
  const mergedStone = Stone.mergeAll(stones);
  const releaseNames = Object.keys(releases).sort();
  const stoneNames = [...new Set(mergedStone.allPackages)].sort();
  if (JSON.stringify(releaseNames) !== JSON.stringify(stoneNames)) {
    throw refusal(RELEASE_PLAN_CHANGED_TAG, "Archived stones do not match currentRelease packages", RECREATE_HINT);
  }

  const expected = Package.applyStone(
    mergedStone,
    new Map(packages.map((pkg) => [pkg.name, pkg])),
    dependentsOptions(config).kinds,
  );
  for (const pkg of expected) {
    const releaseVersion = releases[pkg.name]?.newVersion;
    const expectedVersion =
      pkg.bump === BumpType.Snapshot ? pkg.newVersion?.replace(SNAPSHOT_DATE_SUFFIX, "") : pkg.newVersion;
    const actualVersion =
      pkg.bump === BumpType.Snapshot ? releaseVersion?.replace(SNAPSHOT_DATE_SUFFIX, "") : releaseVersion;
    if (expectedVersion !== actualVersion) {
      throw refusal(
        RELEASE_PLAN_CHANGED_TAG,
        `Archived stones do not produce ${pkg.name}@${releaseVersion ?? "missing"}`,
        RECREATE_HINT,
      );
    }
  }
}

function refusal(tag: PreparedReleaseTag, message: string, hint?: string, cause?: unknown): Exit {
  return new Exit(message, hint, FAILURE_EXIT_CODE, cause === undefined ? { tag } : { cause, tag });
}
