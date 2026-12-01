import { color, Exit, log, note } from "@r5n/cli-core";
import { CLI_BIN, DEFAULT_NPM_TAG } from "../constants";
import { BumpType, Package, Stone } from "../domain";
import {
  dependentsOptions,
  getReleaseMetadataPaths,
  hashReleasePlan,
  hashReleaseSource,
  orderForRelease,
  ReleaseOrchestrator,
  StoneManager,
  WorkspaceScanner,
} from "../services";
import {
  confirmRelease,
  createRollReporter,
  emitReport,
  type RollContext,
  type RollReporter,
  type RollState,
  recordWarning,
  reportDryRun,
  resolveReportNpmTag,
  resolveRollRuntime,
} from "./roll-output";
import { verifyNpmVisibility } from "./roll-release";

const SNAPSHOT_DATE_SUFFIX = /\d{14}$/;
const RECREATE_HINT = "Recreate the release PR before publishing";

type PublishOnlyOptions = { createRelease: boolean; dryRun: boolean; npm: boolean; tags: boolean };

function setFlags(entries: Array<[boolean, string]>): string[] {
  return entries.filter(([present]) => present).map(([, flag]) => flag);
}

export function validateModeFlags(ctx: RollContext): void {
  const { args } = ctx;

  if (args.abort) {
    const incompatible = setFlags([
      [args.changelog !== undefined, "--changelog"],
      [args.createRelease !== undefined, "--create-release"],
      [args.dryRun !== undefined, "--dry-run"],
      [args.keep, "--keep"],
      [args.noCommit, "--no-commit"],
      [args.npm !== undefined, "--npm"],
      [args.preview, "--preview"],
      [args.publishOnly, "--publish-only"],
      [args.push !== undefined, "--push"],
      [args.resume, "--resume"],
      [args.tags !== undefined, "--tags"],
    ]);
    if (incompatible.length > 0) {
      throw new Exit(
        `--abort cannot be combined with ${incompatible.join(", ")}`,
        "Abort discards the incomplete release recorded in the recovery ledger",
      );
    }
    return;
  }

  if (args.resume) {
    const incompatible = setFlags([
      [args.changelog !== undefined, "--changelog"],
      [args.createRelease !== undefined, "--create-release"],
      [args.dryRun !== undefined, "--dry-run"],
      [args.keep, "--keep"],
      [args.noCommit, "--no-commit"],
      [args.npm !== undefined, "--npm"],
      [args.preview, "--preview"],
      [args.publishOnly, "--publish-only"],
      [args.push !== undefined, "--push"],
      [args.tags !== undefined, "--tags"],
    ]);
    if (incompatible.length > 0) {
      throw new Exit(
        `--resume cannot be combined with ${incompatible.join(", ")}`,
        "Resume uses the operation settings recorded in the active release ledger",
      );
    }
    return;
  }

  if (args.keep && !args.preview) {
    throw new Exit("--keep requires --preview", "Pass --preview --keep to write the changelogs and keep them");
  }

  if (args.preview && args.dryRun) {
    throw new Exit(
      "--preview cannot be combined with --dry-run",
      "Preview writes the changelog files and reverts them unless --keep is passed",
    );
  }

  if (!args.publishOnly) return;

  const incompatible = setFlags([
    [args.changelog !== undefined, "--changelog"],
    [args.noCommit, "--no-commit"],
    [args.preview, "--preview"],
    [args.push !== undefined, "--push"],
  ]);
  if (incompatible.length > 0) {
    throw new Exit(
      `--publish-only cannot be combined with ${incompatible.join(", ")}`,
      "Publish-only supports --create-release, --dry-run, --npm, --tags, and --yes",
    );
  }
}

export async function executePublishOnly(state: RollState): Promise<number | undefined> {
  const { ctx } = state;
  await ReleaseOrchestrator.assertNoActiveRelease();
  const currentRelease = ctx.config.get("currentRelease");

  if (!currentRelease) {
    throw new Exit(
      "No currentRelease found in config",
      `Run \`${CLI_BIN} actions release-pr\` first to prepare a release`,
    );
  }

  const sourceHash = await hashReleaseSource(...getReleaseMetadataPaths(ctx.config));
  if (sourceHash !== currentRelease.sourceHash) {
    throw new Exit("Current checkout does not match the prepared release source", RECREATE_HINT);
  }

  const releaseStones = await new StoneManager(ctx.config)
    .getReleasedStones(currentRelease.timestamp, currentRelease.stoneIds)
    .catch((error: unknown) => {
      throw new Exit(error instanceof Error ? error.message : String(error), RECREATE_HINT);
    });
  if (releaseStones.length === 0) {
    throw new Exit("No archived stones found for currentRelease", RECREATE_HINT);
  }
  const planHash = hashReleasePlan(
    {
      packages: currentRelease.packages,
      sourceHash: currentRelease.sourceHash,
      stoneIds: currentRelease.stoneIds,
      timestamp: currentRelease.timestamp,
    },
    releaseStones.map((stone) => stone.toJson()),
  );
  if (planHash !== currentRelease.planHash) {
    throw new Exit("Prepared release plan has changed", RECREATE_HINT);
  }

  const packageEntries = Object.entries(currentRelease.packages);
  if (packageEntries.length === 0) {
    throw new Exit("No packages in currentRelease", "The release config appears to be empty");
  }

  const { packages: allPackages } = await WorkspaceScanner.scan({ single: ctx.config.get("single") });
  const packagesToPublish: Package[] = [];

  for (const [name, { oldVersion, newVersion }] of packageEntries) {
    const pkg = allPackages.get(name);
    if (!pkg) {
      throw new Exit(`Package ${name} from currentRelease is missing from the workspace`);
    }
    if (pkg.version !== newVersion) {
      throw new Exit(
        `Package ${name} is at ${pkg.version}, but currentRelease expects ${newVersion}`,
        "Check out the exact release commit before publishing",
      );
    }
    packagesToPublish.push(pkg.withVersions(oldVersion, newVersion));
  }
  validateArchivedPackagePlan(ctx, releaseStones, currentRelease.packages, packagesToPublish);

  const reporter = createRollReporter(ctx.json);
  const { cycle, ordered } = orderForRelease(packagesToPublish);
  if (cycle.length > 0) {
    recordWarning(state, `Dependency cycle between ${cycle.join(", ")}; publish order may not satisfy every pin`);
  }

  reporter.info(color.bold("Publish-only mode"));
  reporter.info(color.dim(`Timestamp: ${currentRelease.timestamp}`));
  reporter.info(color.dim(`Stones: ${currentRelease.stoneIds.join(", ")}`));
  reporter.info("");
  reporter.info(color.bold("Packages to publish:"));
  for (const pkg of ordered) reporter.info(`  ${pkg.name}@${pkg.newVersion ?? pkg.version}`);
  reporter.info("");

  const release = ctx.config.get("release");
  const options: PublishOnlyOptions = {
    createRelease: ctx.args.createRelease ?? release.createRelease,
    dryRun: ctx.args.dryRun ?? false,
    npm: ctx.args.npm ?? release.npm,
    tags: ctx.args.tags ?? release.tags,
  };

  reporter.info(
    color.dim(`Operations: npm=${options.npm} tags=${options.tags} createRelease=${options.createRelease}`),
  );

  state.report = {
    mode: "publish-only",
    npmTag: DEFAULT_NPM_TAG,
    packages: ordered,
    stones: releaseStones,
    tagsEnabled: options.tags,
  };
  state.report.npmTag = resolveReportNpmTag(state, ordered, options.npm);

  if (options.createRelease && !options.tags) {
    throw new Exit(
      "Provider releases require pushed git tags",
      "Enable --tags so the provider cannot create an implicit tag",
    );
  }

  if (!options.npm && !options.tags && !options.createRelease) {
    throw new Exit(
      "Nothing to publish: npm, tags, and provider release are all disabled",
      "Enable --npm, --tags, or --create-release",
    );
  }

  const orchestrator = new ReleaseOrchestrator(
    ctx.config,
    { ...options, changelog: false, push: false },
    resolveRollRuntime(ctx),
  );

  if (options.dryRun) {
    reporter.info(color.yellow("[dry-run] Would publish packages"));
    const blockers = await orchestrator.inspectPreflight(ordered, releaseStones, { publishOnly: true });
    return reportDryRun(state, reporter, blockers);
  }

  if (!(await confirmRelease(ctx, "Proceed with publishing?"))) return undefined;

  await executePublish(state, reporter, orchestrator, ordered, releaseStones, options);
  return undefined;
}

async function executePublish(
  state: RollState,
  reporter: RollReporter,
  orchestrator: ReleaseOrchestrator,
  packages: Package[],
  releaseStones: Stone[],
  options: PublishOnlyOptions,
): Promise<void> {
  const s = reporter;
  await orchestrator.preflight(packages, releaseStones, { publishOnly: true });
  try {
    await orchestrator.initializeExternalRelease(packages, releaseStones, true);
    state.report.ledger = orchestrator.getLedgerSnapshot() ?? undefined;

    if (options.tags) {
      s.start("Creating git tags...");
      await orchestrator.createGitTags(packages);
      s.stop("Git tags created");
    }

    await orchestrator.finalizeExternalRelease(packages, releaseStones);

    if (options.npm) {
      s.start("Preparing NPM packages...");
      await orchestrator.prepareNpmPublish(packages);
      s.stop("NPM packages prepared");
    }

    await orchestrator.markExternalReleaseReady();

    if (options.tags) {
      s.start("Pushing git tags...");
      await orchestrator.pushRelease();
      s.stop("Git tags pushed");
    }

    if (options.npm) {
      s.start("Publishing to NPM...");
      await orchestrator.publishToNpm(packages);
      s.stop("Published to NPM");
    }

    if (options.createRelease) {
      s.start("Creating release...");
      await orchestrator.createGitRelease(releaseStones, packages);
      s.stop("Release created");
    }

    await orchestrator.completeRelease();
    state.report.ledger = orchestrator.getLedgerSnapshot() ?? state.report.ledger;
    await verifyNpmVisibility(state, s);

    s.note(
      `Published ${color.bold(String(packages.length))} package(s)\nRun ${color.green(`${CLI_BIN} check`)} to verify`,
      color.green("Publish complete"),
    );
    emitReport(state, "completed");
  } catch (error) {
    state.report.ledger = orchestrator.getLedgerSnapshot() ?? state.report.ledger;
    if (orchestrator.hasCrossedIrreversibleBoundary()) {
      s.stop("Publish incomplete, local state preserved");
      throw orchestrator.createIncompleteReleaseError(error);
    }

    s.stop("Publish failed");
    try {
      await orchestrator.rollback();
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Publish failed and rollback could not be completed; local release state was preserved",
      );
    }
    state.report.ledger = undefined;
    throw error;
  }
}

export async function executeAbort(state: RollState): Promise<void> {
  const outcome = await ReleaseOrchestrator.abort(resolveRollRuntime(state.ctx));
  const { commitDiscarded, deletedTags } = outcome;

  state.report = { ledger: outcome.ledger, mode: "abort", npmTag: DEFAULT_NPM_TAG, packages: [], stones: [] };
  for (const warning of outcome.warnings) recordWarning(state, warning);

  if (!state.ctx.json) {
    const discarded = [
      commitDiscarded ? "the release commit" : undefined,
      deletedTags.length > 0 ? `tags ${deletedTags.join(", ")}` : undefined,
    ].filter((part): part is string => part !== undefined);
    log.info(
      discarded.length > 0
        ? `Release ${outcome.ledger.id} abandoned; discarded ${discarded.join(" and ")}`
        : `Release ${outcome.ledger.id} abandoned`,
    );
  }
  emitReport(state, "aborted", { abort: { commitDiscarded, deletedTags } });
}

export async function executeResume(state: RollState): Promise<void> {
  const { ctx } = state;
  const { ledger, packages, stones } = await ReleaseOrchestrator.resume(ctx.config, resolveRollRuntime(ctx));

  state.report = {
    ledger: ledger ?? undefined,
    mode: "resume",
    npmTag: ledger?.options.npmTag ?? DEFAULT_NPM_TAG,
    packages,
    stones,
    tagsEnabled: ledger?.options.tags ?? false,
  };
  await verifyNpmVisibility(state, createRollReporter(ctx.json));

  if (!ctx.json) {
    note(
      `Released ${color.bold(String(packages.length))} package(s)\nRun ${color.green(`${CLI_BIN} check`)} to verify`,
      color.green("Release resumed"),
    );
  }
  emitReport(state, "completed");
}

function validateArchivedPackagePlan(
  ctx: RollContext,
  stones: Stone[],
  releases: Record<string, { oldVersion: string; newVersion: string }>,
  packages: Package[],
): void {
  const mergedStone = Stone.mergeAll(stones);
  const releaseNames = Object.keys(releases).sort();
  const stoneNames = [...new Set(mergedStone.allPackages)].sort();
  if (JSON.stringify(releaseNames) !== JSON.stringify(stoneNames)) {
    throw new Exit("Archived stones do not match currentRelease packages", RECREATE_HINT);
  }

  const expected = Package.applyStone(
    mergedStone,
    new Map(packages.map((pkg) => [pkg.name, pkg])),
    dependentsOptions(ctx.config).kinds,
  );
  for (const pkg of expected) {
    const releaseVersion = releases[pkg.name]?.newVersion;
    const expectedVersion =
      pkg.bump === BumpType.Snapshot ? pkg.newVersion?.replace(SNAPSHOT_DATE_SUFFIX, "") : pkg.newVersion;
    const actualVersion =
      pkg.bump === BumpType.Snapshot ? releaseVersion?.replace(SNAPSHOT_DATE_SUFFIX, "") : releaseVersion;
    if (expectedVersion !== actualVersion) {
      throw new Exit(`Archived stones do not produce ${pkg.name}@${releaseVersion ?? "missing"}`, RECREATE_HINT);
    }
  }
}
