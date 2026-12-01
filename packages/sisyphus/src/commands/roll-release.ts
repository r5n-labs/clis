import { rm } from "node:fs/promises";
import { color } from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import type { Package, Stone } from "../domain";
import { awaitNpmVisibility, describeNpmVisibility, ReleaseOrchestrator, StoneManager } from "../services";
import { emitReport, type RollReporter, type RollState, recordWarning, resolveRollRuntime } from "./roll-output";

export type RollOptions = {
  changelog: boolean;
  commit: boolean;
  createRelease: boolean;
  dryRun: boolean;
  npm: boolean;
  push: boolean;
  tags: boolean;
};

export async function executeRelease(
  state: RollState,
  reporter: RollReporter,
  stone: Stone,
  packages: Package[],
  originalStones: Stone[],
  options: RollOptions,
): Promise<void> {
  const { config } = state.ctx;
  const orchestrator = new ReleaseOrchestrator(config, options, resolveRollRuntime(state.ctx));
  const previousLastStone = { ...config.get("lastStone") };
  const configPath = config.path;
  const previousConfigText = (await Bun.file(configPath).exists()) ? await Bun.file(configPath).text() : null;
  const stoneManager = new StoneManager(config);
  const stoneSnapshots = new Map<string, string>();
  for (const originalStone of originalStones) {
    const stonePath = stoneManager.getFilePath(originalStone.id);
    if (await Bun.file(stonePath).exists()) stoneSnapshots.set(stonePath, await Bun.file(stonePath).text());
  }
  const preReleaseHead = await getCurrentCommit();
  await orchestrator.preflight(packages, originalStones);

  const s = reporter;

  try {
    await orchestrator.initializeExternalRelease(packages, originalStones, false);
    state.report.ledger = orchestrator.getLedgerSnapshot() ?? undefined;

    s.start("Updating package versions...");
    await orchestrator.updatePackageVersions(packages);
    s.stop("Package versions updated");

    if (options.changelog) {
      s.start("Generating changelogs...");
      await orchestrator.generateChangelogs(originalStones, packages);
      s.stop("Changelogs generated");
    }

    for (const original of originalStones) await stoneManager.delete(original.id);

    if (options.commit) {
      s.start("Creating release commit...");
      config.set("lastStone", { commit: preReleaseHead, date: new Date().toISOString() });
      await orchestrator.createCommit(stone, packages, originalStones);
      state.report.releaseCommit = await getCurrentCommit();
      s.stop("Release commit created");
    }

    if (options.tags) {
      s.start("Creating git tags...");
      await orchestrator.createGitTags(packages);
      s.stop("Git tags created");
    }

    await orchestrator.finalizeExternalRelease(packages, originalStones);

    if (options.npm) {
      s.start("Preparing NPM packages...");
      await orchestrator.prepareNpmPublish(packages);
      s.stop("NPM packages prepared");
    }

    await orchestrator.markExternalReleaseReady();

    if (options.push) {
      s.start("Pushing to remote...");
      await orchestrator.pushRelease();
      s.stop("Pushed to remote");
    }

    if (options.npm) {
      s.start("Publishing to NPM...");
      await orchestrator.publishToNpm(packages);
      s.stop("Published to NPM");
    }

    if (options.createRelease) {
      s.start("Creating release...");
      await orchestrator.createGitRelease(originalStones, packages);
      s.stop("Release created");
    }

    await orchestrator.completeRelease();
    state.report.ledger = orchestrator.getLedgerSnapshot() ?? state.report.ledger;
    await verifyNpmVisibility(state, s);

    s.note(
      `Released ${color.bold(String(packages.length))} package(s)\nRun ${color.green(`${CLI_BIN} check`)} to verify`,
      color.green("Release complete"),
    );
    emitReport(state, "completed");
  } catch (error) {
    state.report.ledger = orchestrator.getLedgerSnapshot() ?? state.report.ledger;
    if (orchestrator.hasCrossedIrreversibleBoundary()) {
      s.stop("Release incomplete, local state preserved");
      throw orchestrator.createIncompleteReleaseError(error);
    }

    s.stop("Release failed, rolling back...");
    try {
      await orchestrator.rollback(false);
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        "Release failed and rollback could not be completed; local release state was preserved",
      );
    }
    try {
      config.set("lastStone", previousLastStone);
      for (const original of originalStones) await stoneManager.save(original);
      for (const [stonePath, stoneText] of stoneSnapshots) await Bun.write(stonePath, stoneText);
      if (previousConfigText === null) await rm(configPath, { force: true });
      else await Bun.write(configPath, previousConfigText);
    } catch (restorationError) {
      throw new AggregateError(
        [error, restorationError],
        "Release failed and local metadata could not be restored; local release state was preserved",
      );
    }
    try {
      await orchestrator.removeReleaseLedger();
    } catch (cleanupError) {
      throw new AggregateError(
        [error, cleanupError],
        "Release failed and the recovery ledger could not be removed; remove it before the next roll",
      );
    }
    state.report.ledger = undefined;
    state.report.releaseCommit = undefined;
    throw error;
  }
}

export async function verifyNpmVisibility(state: RollState, reporter: RollReporter): Promise<void> {
  const ledger = state.report.ledger;
  if (!ledger?.options.npm || state.npmVisibilityTimeout === 0) return;

  reporter.start("Checking npm registry visibility...");
  try {
    state.report.npmVisibility = await awaitNpmVisibility(ledger, state.npmVisibilityTimeout);
    reporter.stop("Npm registry visibility checked");
  } catch (error) {
    reporter.stop("Npm registry visibility check failed");
    recordWarning(
      state,
      `Could not check npm registry visibility: ${error instanceof Error ? error.message : String(error)}`,
    );
    return;
  }

  for (const warning of describeNpmVisibility(state.report.npmVisibility, state.npmVisibilityTimeout)) {
    recordWarning(state, warning);
  }
}

async function getCurrentCommit(): Promise<string> {
  const result = await Bun.$`git rev-parse HEAD`.quiet().nothrow();
  return result.exitCode === 0 ? result.stdout.toString().trim() : "";
}
