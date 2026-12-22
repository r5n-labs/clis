import { color, Exit, log, note, UsageError } from "@r5n/cli-core";
import { CLI_BIN, DEFAULT_NPM_TAG } from "../constants";
import type { Package, Stone } from "../domain";
import { loadPreparedRelease, orderForRelease, ReleaseOrchestrator } from "../services";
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

type PublishOnlyOptions = { createRelease: boolean; dryRun: boolean; npm: boolean; tags: boolean };

function setFlags(entries: Array<[boolean, string]>): string[] {
  return entries.filter(([present]) => present).map(([, flag]) => flag);
}

type RecordedMode = "abort" | "resume";

const RECORDED_MODE_HINTS: Record<RecordedMode, string> = {
  abort: "Abort discards the incomplete release recorded in the recovery ledger",
  resume: "Resume uses the operation settings recorded in the active release ledger",
};

function incompatibleWith(mode: RecordedMode, args: RollContext["args"]): string[] {
  return setFlags([
    [args.changelog !== undefined, "--changelog"],
    [args.createRelease !== undefined, "--create-release"],
    [args.dryRun !== undefined, "--dry-run"],
    [args.npm !== undefined, "--npm"],
    [args.publishOnly, "--publish-only"],
    [args.push !== undefined, "--push"],
    [mode === "abort" && args.resume, "--resume"],
    [args.tags !== undefined, "--tags"],
  ]);
}

export function validateModeFlags(ctx: RollContext): void {
  const { args } = ctx;
  const mode: RecordedMode | undefined = args.abort ? "abort" : args.resume ? "resume" : undefined;

  if (mode) {
    const incompatible = incompatibleWith(mode, args);
    if (incompatible.length === 0) return;
    throw new UsageError(`--${mode} cannot be combined with ${incompatible.join(", ")}`, RECORDED_MODE_HINTS[mode]);
  }

  if (!args.publishOnly) return;

  const incompatible = setFlags([
    [args.changelog !== undefined, "--changelog"],
    [args.push !== undefined, "--push"],
  ]);
  if (incompatible.length === 0) return;
  throw new UsageError(
    `--publish-only cannot be combined with ${incompatible.join(", ")}`,
    "Publish-only supports --create-release, --dry-run, --npm, --tags, and --yes",
  );
}

export async function executePublishOnly(state: RollState): Promise<number | undefined> {
  const { ctx } = state;
  await ReleaseOrchestrator.assertNoActiveRelease();
  const { currentRelease, packages: packagesToPublish, stones: releaseStones } = await loadPreparedRelease(ctx.config);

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
