import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { canPrompt, color, confirm, Exit } from "@r5n/cli-core";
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
  type ReleaseReportMode,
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
import { executeAbort, executePublishOnly, executeResume, validateModeFlags } from "./roll-publish";
import { executeRelease, type RollOptions } from "./roll-release";

const IGNORED_ONLY_WARNING = "Pending stones reference only ignored packages";

export const roll = defineCommand({
  name: "roll",
  description: "Execute a release from pending stones",
  args: rollArgs,
  json: true,
  examples: [
    "sis roll --dry-run",
    "sis roll --npm --tags --push --yes",
    "sis roll --json --yes",
    "sis roll --resume --json",
  ],
  run: async (ctx) => {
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
    return executePublishOnly(state);
  }

  await ReleaseOrchestrator.assertNoActiveRelease();
  const options = resolveOptions(ctx);

  const stones = await new StoneManager(ctx.config).list();
  if (stones.length === 0) {
    throw new Exit("No pending stones found", `Create a stone with ${color.green(`${CLI_BIN} version`)} first`);
  }

  const { packages } = await WorkspaceScanner.scan({ single: ctx.config.get("single") });

  const ignore = ctx.config.get("ignore") ?? [];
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
  const mode: ReleaseReportMode = options.dryRun ? "dry-run" : ctx.args.preview ? "preview" : "release";

  if (updatedPackages.length === 0) {
    recordWarning(state, IGNORED_ONLY_WARNING);
    state.report = { mode, npmTag: DEFAULT_NPM_TAG, packages: [], stones, tagsEnabled: options.tags };
    emitReport(state, "planned");
    return undefined;
  }

  state.report = { mode, npmTag: DEFAULT_NPM_TAG, packages: updatedPackages, stones, tagsEnabled: options.tags };
  state.report.npmTag = resolveReportNpmTag(state, updatedPackages, options.npm);

  if (ctx.args.preview) {
    await previewChangelogs(state, stones, updatedPackages);
    return undefined;
  }

  const reporter = createRollReporter(ctx.json);
  printPreview(reporter, mergedStone, updatedPackages, options);

  if (options.dryRun) {
    const orchestrator = new ReleaseOrchestrator(ctx.config, options, resolveRollRuntime(ctx));
    return reportDryRun(state, reporter, await orchestrator.inspectPreflight(updatedPackages, stones));
  }

  if (!(await confirmRelease(ctx, "Proceed with release?"))) return undefined;

  await executeRelease(state, reporter, mergedStone, updatedPackages, stones, options);
  return undefined;
}

function planPackages(state: RollState, packages: Package[]): Package[] {
  const { kept, skipped } = excludeIgnored(packages, state.ctx.config.get("ignore") ?? []);
  if (skipped.length > 0) recordWarning(state, `Excluded by config.ignore: ${skipped.join(", ")}`);

  const { cycle, ordered } = orderForRelease(kept);
  if (cycle.length > 0) {
    recordWarning(state, `Dependency cycle between ${cycle.join(", ")}; publish order may not satisfy every pin`);
  }

  return ordered;
}

async function previewChangelogs(state: RollState, stones: Stone[], packages: Package[]): Promise<void> {
  const { ctx } = state;
  const changelogConfig = ctx.config.get("changelog");
  const generator = createChangelogGenerator(ctx.config);
  const reporter = createRollReporter(ctx.json);

  reporter.start("Generating changelog preview...");
  await generator.generate(stones, packages);
  reporter.stop("Changelog preview generated");

  const changelogFiles = packages.map((pkg) => join(dirname(pkg.file), changelogConfig.filename));
  if (changelogConfig.root) changelogFiles.push(changelogConfig.filename);

  const preview = await describePreview(ctx, reporter, changelogFiles).catch(async (error: unknown) => {
    await generator.rollback();
    reporter.info(color.dim("Changes reverted"));
    throw error;
  });

  if (preview.kept) {
    reporter.info(color.yellow("Changes kept"));
  } else {
    await generator.rollback();
    reporter.info(color.dim("Changes reverted"));
  }

  emitReport(state, "previewed", { preview });
}

async function describePreview(
  ctx: RollContext,
  reporter: RollReporter,
  files: readonly string[],
): Promise<{ changelogs: ReleaseReportChangelog[]; kept: boolean }> {
  const changelogs: ReleaseReportChangelog[] = [];
  for (const file of files) {
    const content = await readChangelog(file);
    if (content !== null) changelogs.push({ content, file });
  }
  reporter.info(`\nPreview files written:\n${files.map((file) => color.dim(`  ${file}`)).join("\n")}`);
  reporter.info("");
  return { changelogs, kept: await shouldKeepPreview(ctx) };
}

async function readChangelog(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf-8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

async function shouldKeepPreview(ctx: RollContext): Promise<boolean> {
  if (ctx.args.keep) return true;
  if (ctx.args.yes || !canPrompt(ctx)) return false;
  return !(await confirm({ initialValue: true, message: "Revert changes?" }));
}

function resolveOptions(ctx: RollContext): RollOptions {
  const release = ctx.config.get("release");
  const changelog = ctx.config.get("changelog");
  const commit = !ctx.args.noCommit;

  if (!commit) {
    const dropped = [
      ctx.args.createRelease ? "--create-release" : undefined,
      ctx.args.push ? "--push" : undefined,
      ctx.args.tags ? "--tags" : undefined,
    ].filter((flag): flag is string => flag !== undefined);
    if (dropped.length > 0) {
      throw new Exit(
        `--no-commit cannot be combined with ${dropped.join(", ")}`,
        "Tags, pushes, and provider releases require the release commit",
      );
    }
  }

  const options = {
    changelog: ctx.args.changelog ?? changelog.generate,
    commit,
    createRelease: commit ? (ctx.args.createRelease ?? release.createRelease) : false,
    dryRun: ctx.args.dryRun ?? false,
    npm: ctx.args.npm ?? release.npm,
    push: commit ? (ctx.args.push ?? release.push) : false,
    tags: commit ? (ctx.args.tags ?? release.tags) : false,
  };

  if (options.createRelease && (!options.tags || !options.push)) {
    throw new Exit(
      "Provider releases require both git tags and a remote push",
      "Enable --tags and --push so the provider cannot create an implicit tag",
    );
  }
  if (!options.commit && options.npm) {
    throw new Exit(
      "Npm publication requires a release commit",
      "Remove --no-commit so package artifacts are bound to committed source",
    );
  }

  return options;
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
