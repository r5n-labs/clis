import type { ConfigManager, Exit } from "@r5n/cli-core";
import type { Package, Stone } from "../domain";
import type { SisyphusConfig } from "../types";
import { type AbortOutcome, abortActiveRelease } from "./release/abort";
import { finalizeExternalRelease, initializeExternalRelease } from "./release/ledger-plan";
import { createReleaseCommit, createReleaseTags } from "./release/local-release";
import { prepareNpmArtifacts } from "./release/npm-artifacts";
import { publishToNpm } from "./release/npm-publish";
import {
  assertNoActiveRelease,
  inspectPreflight,
  type PreflightIssue,
  type PreflightScope,
  runPreflight,
} from "./release/preflight";
import { createProviderReleases } from "./release/provider-release";
import { pushReleaseRefs } from "./release/release-push";
import { type ResumeResult, resumeRelease } from "./release/resume";
import { removeReleaseLedger, rollbackRelease } from "./release/rollback";
import { withReleaseRunLock } from "./release/run-lock";
import {
  completeRelease,
  createIncompleteReleaseError,
  createReleaseSession,
  hasCrossedIrreversibleBoundary,
  NON_INTERACTIVE_RUNTIME,
  type ReleaseOptions,
  type ReleaseRuntime,
  type ReleaseSession,
} from "./release/session";
import type { ReleaseLedgerData } from "./release-ledger";

export type { AbortOutcome } from "./release/abort";
export type { PreflightIssue, PreflightScope } from "./release/preflight";
export type { ReleaseOptions, ReleaseRuntime } from "./release/session";

export class ReleaseOrchestrator {
  private readonly session: ReleaseSession;

  constructor(
    config: ConfigManager<SisyphusConfig>,
    options: ReleaseOptions,
    runtime: ReleaseRuntime = NON_INTERACTIVE_RUNTIME,
  ) {
    this.session = createReleaseSession(config, options, runtime);
  }

  static async assertNoActiveRelease(): Promise<void> {
    await assertNoActiveRelease();
  }

  static async resume(
    config: ConfigManager<SisyphusConfig>,
    runtime: ReleaseRuntime = NON_INTERACTIVE_RUNTIME,
  ): Promise<ResumeResult> {
    return resumeRelease(config, runtime);
  }

  static async withRunLock<T>(run: () => Promise<T>): Promise<T> {
    return withReleaseRunLock(run);
  }

  static async abort(runtime: ReleaseRuntime = NON_INTERACTIVE_RUNTIME): Promise<AbortOutcome> {
    return abortActiveRelease(runtime);
  }

  async preflight(packages: Package[], stones: Stone[], scope?: PreflightScope): Promise<void> {
    await runPreflight(this.session, packages, stones, scope);
  }

  async inspectPreflight(packages: Package[], stones: Stone[], scope?: PreflightScope): Promise<PreflightIssue[]> {
    return inspectPreflight(this.session, packages, stones, scope);
  }

  async initializeExternalRelease(packages: Package[], stones: Stone[], publishOnly: boolean): Promise<void> {
    await initializeExternalRelease(this.session, packages, stones, publishOnly);
  }

  async updatePackageVersions(packages: Package[]): Promise<void> {
    if (this.session.options.dryRun) return;
    await this.session.packageUpdater.updateAll(packages);
  }

  async generateChangelogs(stones: Stone[], packages: Package[]): Promise<void> {
    if (this.session.options.dryRun) return;
    await this.session.changelogGenerator.generate(stones, packages);
  }

  async createCommit(stone: Stone, packages: Package[], originalStones: Stone[]): Promise<void> {
    await createReleaseCommit(this.session, stone, packages, originalStones);
  }

  async createGitTags(packages: Package[]): Promise<void> {
    await createReleaseTags(this.session, packages);
  }

  async finalizeExternalRelease(packages: Package[], stones: Stone[]): Promise<void> {
    await finalizeExternalRelease(this.session, packages, stones);
  }

  async prepareNpmPublish(packages: Package[]): Promise<void> {
    await prepareNpmArtifacts(this.session, packages);
  }

  async markExternalReleaseReady(): Promise<void> {
    if (this.session.ledger) await this.session.ledger.setPhase("local-ready");
  }

  async pushRelease(): Promise<void> {
    if (this.session.options.dryRun) return;
    await pushReleaseRefs(this.session);
  }

  async publishToNpm(packages: Package[]): Promise<void> {
    await publishToNpm(this.session, packages);
  }

  async createGitRelease(stones: Stone[], packages: Package[]): Promise<void> {
    await createProviderReleases(this.session, stones, packages);
  }

  async completeRelease(): Promise<void> {
    await completeRelease(this.session);
  }

  hasCrossedIrreversibleBoundary(): boolean {
    return hasCrossedIrreversibleBoundary(this.session);
  }

  createIncompleteReleaseError(error: unknown): Exit {
    return createIncompleteReleaseError(this.session, error);
  }

  async rollback(removeLedger = true): Promise<boolean> {
    return rollbackRelease(this.session, removeLedger);
  }

  async removeReleaseLedger(): Promise<void> {
    await removeReleaseLedger(this.session);
  }

  getLedgerSnapshot(): ReleaseLedgerData | null {
    return this.session.ledger?.data ?? null;
  }
}
