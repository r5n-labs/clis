import { color, Exit, UsageError } from "@r5n/cli-core";
import { CLI_BIN, DEFAULT_NPM_TAG } from "../constants";
import { defineCommand } from "../define-command";
import { Package, Stone } from "../domain";
import {
  createChangelogGenerator,
  dependentsOptions,
  excludeIgnored,
  explainEmptyRelease,
  orderForRelease,
  ReleaseLedger,
  ReleaseOrchestrator,
  type ReleaseReportChangelog,
  resolveNpmVisibilityTimeout,
  StoneManager,
  stripIgnoredFromStones,
  WorkspaceScanner,
} from "../services";
import {
  confirmRelease,
  createRollReporter,
  createRollState,
  emitReport,
  type RollContext,
  type RollReporter,
  type RollState,
  recordWarning,
  reportDryRun,
  resolveReportNpmTag,
  resolveRollRuntime,
  rollArgs,
} from "./roll-output";
import { loadGitProvider, type ProviderLoader, runReleasePr } from "./roll-pr";
import { executeAbort, executePublishOnly, executeResume, validateModeFlags } from "./roll-publish";
import { executeRelease, type RollOptions } from "./roll-release";

const IGNORED_ONLY_WARNING = "Pending stones reference only ignored packages";

export function createRollCommand(loadProvider: ProviderLoader = loadGitProvider) {
  return defineCommand({
    name: "roll",
    description: "Release the pending stones, or prepare the release pull request with --pr",
    args: rollArgs,
    json: true,
    examples: [
      "sis roll --dry-run",
      "sis roll --npm --tags --push --yes",
      "sis roll --json --yes",
      "sis roll --resume --json",
      "sis roll --pr --dry-run",
      "sis roll --pr --json",
    ],
    run: async (ctx): Promise<number | undefined> => {
      if (ctx.args.pr) {
        await runReleasePr(ctx, loadProvider);
        return undefined;
      }

      const state = createRollState(ctx);
      try {
        return await executeRoll(state);
      } catch (error) {
        if (ctx.json && !state.emitted) {
          state.report.ledger ??= (await ReleaseLedger.loadActive().catch(() => null))?.data;
          emitReport(state, "failed", { error });
        }
        throw error;
      }
    },
  });
}

export const roll = createRollCommand();

async function executeRoll(state: RollState): Promise<number | undefined> {
  const { ctx } = state;
  validateModeFlags(ctx);

  if (ctx.args.abort) {
    state.report.mode = "abort";
    await executeAbort(state);
    return undefined;
  }

  state.npmVisibilityTimeout = resolveNpmVisibilityTimeout(ctx.config.get("release").npmVisibilityTimeout);

  if (ctx.args.resume) {
    state.report.mode = "resume";
    await executeResume(state);
    return undefined;
  }

  if (ctx.args.publishOnly) {
    state.report.mode = "publish-only";
    return withRunLockUnlessDryRun(state, () => executePublishOnly(state));
  }

  return withRunLockUnlessDryRun(state, () => executeNewRelease(state));
}

function withRunLockUnlessDryRun<T>(state: RollState, run: () => Promise<T>): Promise<T> {
  return state.ctx.args.dryRun ? run() : ReleaseOrchestrator.withRunLock(run);
}

async function executeNewRelease(state: RollState): Promise<number | undefined> {
  const { ctx } = state;
  await ReleaseOrchestrator.assertNoActiveRelease();
  const options = resolveOptions(ctx);

  const stones = await new StoneManager(ctx.config).list();
  if (stones.length === 0) {
    throw new Exit("No pending stones found", `Create a stone with ${color.green(`${CLI_BIN} version`)} first`);
  }

  const { packages } = await WorkspaceScanner.scan({
    single: ctx.config.get("single"),
    units: ctx.config.get("units"),
  });

  const ignore = ctx.config.get("ignore");
  const { skipped, stones: plannedStones } = stripIgnoredFromStones(stones, ignore);
  if (skipped.length > 0) recordWarning(state, `Excluded by config.ignore: ${skipped.join(", ")}`);

  const mergedStone = Stone.mergeAll(plannedStones);
  const reason = explainEmptyRelease(mergedStone, packages, ignore);
  if (reason.kind === "unknown-packages") {
    throw new Exit(
      `Pending stones reference unknown packages: ${reason.names.join(", ")}`,
      "Remove the stale stones or restore the packages before rolling",
    );
  }
  const updatedPackages = planPackages(
    state,
    Package.applyStone(mergedStone, packages, dependentsOptions(ctx.config).kinds),
  );
  const mode = options.dryRun ? "dry-run" : "release";

  if (updatedPackages.length === 0) {
    recordWarning(state, IGNORED_ONLY_WARNING);
    state.report = { mode, npmTag: DEFAULT_NPM_TAG, packages: [], stones, tagsEnabled: options.tags };
    emitReport(state, "planned", options.dryRun ? { changelogs: [] } : {});
    return undefined;
  }

  state.report = { mode, npmTag: DEFAULT_NPM_TAG, packages: updatedPackages, stones, tagsEnabled: options.tags };
  state.report.npmTag = resolveReportNpmTag(state, updatedPackages, options.npm);

  const reporter = createRollReporter(ctx.json);
  printPreview(reporter, mergedStone, updatedPackages, options);

  if (options.dryRun) {
    const changelogs = options.changelog
      ? await createChangelogGenerator(ctx.config).render(stones, updatedPackages)
      : [];
    printChangelogs(reporter, changelogs);
    const orchestrator = new ReleaseOrchestrator(ctx.config, options, resolveRollRuntime(ctx));
    const blockers = await orchestrator.inspectPreflight(updatedPackages, stones);
    return reportDryRun(state, reporter, blockers, { changelogs });
  }

  if (!(await confirmRelease(ctx, "Proceed with release?"))) return undefined;

  await executeRelease(state, reporter, mergedStone, updatedPackages, stones, options);
  return undefined;
}

function planPackages(state: RollState, packages: Package[]): Package[] {
  const { kept, skipped } = excludeIgnored(packages, state.ctx.config.get("ignore"));
  if (skipped.length > 0) recordWarning(state, `Excluded by config.ignore: ${skipped.join(", ")}`);

  const { cycle, ordered } = orderForRelease(kept);
  if (cycle.length > 0) {
    recordWarning(state, `Dependency cycle between ${cycle.join(", ")}; publish order may not satisfy every pin`);
  }

  return ordered;
}

function printChangelogs(reporter: RollReporter, changelogs: readonly ReleaseReportChangelog[]): void {
  for (const { entry, file } of changelogs) reporter.info(`${color.bold(file)}\n${color.dim(entry)}`);
}

function resolveOptions(ctx: RollContext): RollOptions {
  const release = ctx.config.get("release");
  const options: RollOptions = {
    changelog: ctx.args.changelog ?? ctx.config.get("changelog").generate,
    createRelease: ctx.args.createRelease ?? release.createRelease,
    dryRun: ctx.args.dryRun ?? false,
    npm: ctx.args.npm ?? release.npm,
    push: ctx.args.push ?? release.push,
    tags: ctx.args.tags ?? release.tags,
  };
  if (!options.createRelease || (options.tags && options.push)) return options;

  const message = "Provider releases require both git tags and a remote push";
  const hint = "Enable --tags and --push so the provider cannot create an implicit tag";
  const disabled = [
    { given: ctx.args.tags, value: options.tags },
    { given: ctx.args.push, value: options.push },
  ].filter((flag) => !flag.value);
  const fromFlags = ctx.args.createRelease !== undefined && disabled.every((flag) => flag.given !== undefined);
  throw fromFlags ? new UsageError(message, hint) : new Exit(message, hint);
}

function printPreview(reporter: RollReporter, stone: Stone, packages: Package[], options: RollOptions): void {
  const lines: string[] = [];

  if (options.dryRun) lines.push(color.bold(color.yellow("[dry-run]")));

  lines.push(`${color.bold("Release:")} ${stone.message}`);
  if (stone.tag) lines.push(`${color.dim("Tag:")} ${stone.tag}`);
  lines.push("", color.bold("Packages:"));
  for (const pkg of packages) lines.push(`  ${pkg.label}`);

  lines.push(
    "",
    color.dim(`Changelog: ${options.changelog ? "yes" : "no"}`),
    color.dim(`Git tags: ${options.tags ? "yes" : "no"}`),
    color.dim(`NPM publish: ${options.npm ? "yes" : "no"}`),
    color.dim(`Push to remote: ${options.push ? "yes" : "no"}`),
    color.dim(`Create release: ${options.createRelease ? "yes" : "no"}`),
  );

  reporter.step(lines.join("\n"));
}
