import { rm } from "node:fs/promises";
import { type ConfigManager, color, errorMessage } from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import type { Package, Stone } from "../domain";
import { awaitNpmVisibility, describeNpmVisibility, ReleaseOrchestrator, StoneManager } from "../services";
import { runInContext } from "../services/release/run";
import type { SisyphusConfig } from "../types";
import { emitReport, type RollReporter, type RollState, recordWarning, resolveRollRuntime } from "./roll-output";

export type RollOptions = {
  changelog: boolean;
  createRelease: boolean;
  dryRun: boolean;
  npm: boolean;
  push: boolean;
  tags: boolean;
};

type LocalSnapshot = {
  config: ConfigManager<SisyphusConfig>;
  configText: string | null;
  lastStone: SisyphusConfig["lastStone"];
  stoneManager: StoneManager;
  stones: readonly Stone[];
  stoneTexts: ReadonlyMap<string, string>;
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
  const snapshot = await snapshotLocalState(config, originalStones);
  const { stoneManager } = snapshot;
  const preReleaseHead = await getCurrentCommit();
  await orchestrator.preflight(packages, originalStones);

  const s = reporter;
  let canRestoreLocalState = false;

  try {
    await orchestrator.initializeExternalRelease(packages, originalStones, false);
    canRestoreLocalState = true;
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

    s.start("Creating release commit...");
    config.set("lastStone", { commit: preReleaseHead, date: new Date().toISOString() });
    await orchestrator.createCommit(stone, packages, originalStones);
    state.report.releaseCommit = await getCurrentCommit();
    s.stop("Release commit created");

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
    if (!canRestoreLocalState) throw error;

    s.stop("Release failed, rolling back...");
    await rollBackRelease(orchestrator, error);
    await restoreLocalState(snapshot, error);
    await removeLedger(orchestrator, error);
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
    recordWarning(state, `Could not check npm registry visibility: ${errorMessage(error)}`);
    return;
  }

  for (const warning of describeNpmVisibility(state.report.npmVisibility, state.npmVisibilityTimeout)) {
    recordWarning(state, warning);
  }
}

async function snapshotLocalState(
  config: ConfigManager<SisyphusConfig>,
  stones: readonly Stone[],
): Promise<LocalSnapshot> {
  const stoneManager = new StoneManager(config);
  const stoneTexts = new Map<string, string>();
  for (const stone of stones) {
    const stonePath = stoneManager.getFilePath(stone.id);
    if (await Bun.file(stonePath).exists()) stoneTexts.set(stonePath, await Bun.file(stonePath).text());
  }

  return {
    config,
    configText: (await Bun.file(config.path).exists()) ? await Bun.file(config.path).text() : null,
    lastStone: { ...config.get("lastStone") },
    stoneManager,
    stones,
    stoneTexts,
  };
}

async function rollBackRelease(orchestrator: ReleaseOrchestrator, error: unknown): Promise<void> {
  try {
    await orchestrator.rollback(false);
  } catch (rollbackError) {
    throw new AggregateError(
      [error, rollbackError],
      "Release failed and rollback could not be completed; local release state was preserved",
    );
  }
}

async function restoreLocalState(snapshot: LocalSnapshot, error: unknown): Promise<void> {
  try {
    await writeLocalState(snapshot);
  } catch (restorationError) {
    throw new AggregateError(
      [error, restorationError],
      "Release failed and local metadata could not be restored; local release state was preserved",
    );
  }
}

async function writeLocalState(snapshot: LocalSnapshot): Promise<void> {
  const { config, configText, lastStone, stoneManager, stones, stoneTexts } = snapshot;
  config.set("lastStone", lastStone);
  for (const original of stones) await stoneManager.save(original);
  for (const [stonePath, stoneText] of stoneTexts) await Bun.write(stonePath, stoneText);
  if (configText === null) {
    await rm(config.path, { force: true });
    return;
  }
  await Bun.write(config.path, configText);
}

async function removeLedger(orchestrator: ReleaseOrchestrator, error: unknown): Promise<void> {
  try {
    await orchestrator.removeReleaseLedger();
  } catch (cleanupError) {
    throw new AggregateError(
      [error, cleanupError],
      "Release failed and the recovery ledger could not be removed; remove it before the next roll",
    );
  }
}

async function getCurrentCommit(): Promise<string> {
  const result = await runInContext(() => Bun.$`git rev-parse HEAD`.quiet(), "Failed to read the current commit");
  return result.stdout.toString().trim();
}
