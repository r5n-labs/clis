import { realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import type { CatalogMap, WorkspaceVersionMap } from "@r5n/tools/scripts/publish-manifest";
import { DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_FILE } from "../../constants";
import { type Package, prebuiltOutputs, type Stone } from "../../domain";
import type { GitProvider } from "../../providers";
import type { SisyphusConfig } from "../../types";
import { type ChangelogGenerator, createChangelogGenerator } from "../ChangelogGenerator";
import { PackageUpdater } from "../PackageUpdater";
import type { ReleaseLedger } from "../release-ledger";
import { StoneManager } from "../StoneManager";
import { createBuildOutputMatcher } from "./build-output-matcher";
import { type ResolvedBuildConfig, resolveBuildConfig } from "./build-outputs";
import { getChangelogFiles } from "./commit-meta";
import { normalizeOwnedPath } from "./git-state";
import { PUSH_NOT_APPLIED } from "./push-reconcile";
import type { RemoteGitContext } from "./remote-git";
import { runInContext } from "./run";

export type ReleaseOptions = {
  changelog: boolean;
  commit?: boolean;
  createRelease: boolean;
  dryRun: boolean;
  npm: boolean;
  push: boolean;
  tags: boolean;
};

export type ReleaseRuntime = { interactive: boolean };

export const NON_INTERACTIVE_RUNTIME: ReleaseRuntime = { interactive: false };

export type CreatedCommit = { baseCommit: string; oid: string; ref: string | null };
export type PreparedNpmPackage = { artifactPath: string; pkg: Package };
export type PreparedNpmPublish = { key: string; packages: PreparedNpmPackage[] };
export type PublishContext = { catalogs: CatalogMap; workspaceVersions: WorkspaceVersionMap };

export type LocalReleaseState = {
  commitCreated: boolean;
  createdCommit: CreatedCommit | null;
  createdTagTargets: Map<string, string>;
  createdTags: string[];
  ownedPaths: string[] | null;
  rollbackBlockedReason: string | null;
};

export type NpmReleaseState = {
  buildConfig: ResolvedBuildConfig | null;
  buildOutputsPrepared: boolean;
  ignoredBuildInputsValidated: boolean;
  prepared: PreparedNpmPublish | null;
  publishContext: PublishContext | null;
};

export type ReleaseSession = {
  readonly changelogGenerator: ChangelogGenerator;
  readonly config: ConfigManager<SisyphusConfig>;
  readonly local: LocalReleaseState;
  readonly npm: NpmReleaseState;
  readonly options: ReleaseOptions;
  readonly packageUpdater: PackageUpdater;
  readonly runtime: ReleaseRuntime;
  readonly stoneManager: StoneManager;
  commitUrlFn: ((hash: string) => string) | null;
  irreversibleOperation: string | null;
  ledger: ReleaseLedger | null;
  provider: GitProvider | null;
  repositoryRoot: string | null;
};

export function createReleaseSession(
  config: ConfigManager<SisyphusConfig>,
  options: ReleaseOptions,
  runtime: ReleaseRuntime,
): ReleaseSession {
  return {
    changelogGenerator: createChangelogGenerator(config),
    commitUrlFn: null,
    config,
    irreversibleOperation: null,
    ledger: null,
    local: {
      commitCreated: false,
      createdCommit: null,
      createdTagTargets: new Map(),
      createdTags: [],
      ownedPaths: null,
      rollbackBlockedReason: null,
    },
    npm: {
      buildConfig: null,
      buildOutputsPrepared: false,
      ignoredBuildInputsValidated: false,
      prepared: null,
      publishContext: null,
    },
    options,
    packageUpdater: new PackageUpdater(),
    provider: null,
    repositoryRoot: null,
    runtime,
    stoneManager: new StoneManager(config),
  };
}

export async function resolveRepositoryRoot(): Promise<string> {
  const result = await runInContext(
    () => Bun.$`git rev-parse --show-toplevel`.quiet(),
    "Failed to resolve git repository root",
  );
  const root = result.stdout.toString().trim();
  if (!root) throw new Error("Git repository root is empty");

  return resolve(root);
}

export async function getRepositoryRoot(session: ReleaseSession): Promise<string> {
  session.repositoryRoot ??= await resolveRepositoryRoot();
  return session.repositoryRoot;
}

export function getRemoteGit(session: ReleaseSession): RemoteGitContext {
  return { interactive: session.runtime.interactive, repositoryRoot: () => getRepositoryRoot(session) };
}

export async function assertRunningFromRepositoryRoot(session: ReleaseSession): Promise<void> {
  const root = await getRepositoryRoot(session);
  if ((await realpath(process.cwd())) === (await realpath(root))) return;
  throw new Exit(`Releases must run from the Git repository root (${root})`, undefined, 1, {
    tag: "NotRepositoryRoot",
  });
}

export function requireLedger(session: ReleaseSession, operation: string): ReleaseLedger {
  if (!session.ledger) throw new Error(`Cannot ${operation} without an active release ledger`);
  return session.ledger;
}

export function crossIrreversibleBoundary(session: ReleaseSession, operation: string): void {
  session.irreversibleOperation ??= operation;
}

export function hasCrossedIrreversibleBoundary(session: ReleaseSession): boolean {
  return session.irreversibleOperation !== null || session.ledger?.hasExternalProgress() === true;
}

export function getBuildConfig(session: ReleaseSession): ResolvedBuildConfig {
  if (!session.npm.buildConfig) {
    const build = resolveBuildConfig(session.config.get("release")?.build);
    const unitOutputs = Object.values(session.config.get("units") ?? {}).flatMap((unit) =>
      prebuiltOutputs(unit.prebuilt),
    );
    session.npm.buildConfig =
      unitOutputs.length === 0
        ? build
        : { ...build, matcher: createBuildOutputMatcher([...build.outputs, ...unitOutputs]) };
  }
  return session.npm.buildConfig;
}

export function getPackageSetKey(packages: readonly Package[]): string {
  return packages.map((pkg) => `${pkg.name}\u0000${pkg.file}`).join("\u0000");
}

export async function getOwnedPaths(session: ReleaseSession, packages: Package[], stones: Stone[]): Promise<string[]> {
  const repositoryRoot = await getRepositoryRoot(session);
  const changelogFiles = session.options.changelog ? getChangelogFiles(session.config.get("changelog"), packages) : [];
  const candidates = [
    ...packages.flatMap((pkg) => pkg.releaseFiles),
    ...changelogFiles,
    join(DEFAULT_CONFIG_DIR, DEFAULT_CONFIG_FILE),
    ...session.stoneManager.getFilePaths(stones),
  ];
  const normalized = [...new Set(candidates.map((path) => normalizeOwnedPath(repositoryRoot, path)))].sort();
  const previous = session.local.ownedPaths;

  if (
    previous &&
    (previous.length !== normalized.length || previous.some((path, index) => path !== normalized[index]))
  ) {
    throw new Error("Release paths changed");
  }

  session.local.ownedPaths = normalized;
  return normalized;
}

export function createIncompleteReleaseError(session: ReleaseSession, error: unknown): Exit {
  if (error instanceof Exit && error._tag === PUSH_NOT_APPLIED) return error;
  const operation = session.irreversibleOperation ?? "an external release operation";
  const releaseError = new Exit(
    `Release incomplete after ${operation} began`,
    "Local state preserved; run sis roll --resume to reconcile and continue.",
  );
  releaseError.cause = error;
  return releaseError;
}

export async function completeRelease(session: ReleaseSession): Promise<void> {
  if (session.ledger) await session.ledger.complete();
}
