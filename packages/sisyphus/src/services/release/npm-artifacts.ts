import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { resolveNpmAccess } from "@r5n/tools/scripts/npm-access";
import { extractCatalogs, type RootManifest } from "@r5n/tools/scripts/publish-manifest";
import { type Package, releaseMembers } from "../../domain";
import { renderPublishManifest, workspaceVersionsFromPackages } from "../PublishManifest";
import type { ReleaseLedger } from "../release-ledger";
import { WorkspaceScanner } from "../WorkspaceScanner";
import { assertBuildOutputsUntracked, cleanBuildOutputs, runBuildCommand } from "./build-outputs";
import { validateReleaseCommitCandidate } from "./commit-tree";
import { getHeadCommit, getPublishSourceStatus, validatePublishSources } from "./git-state";
import {
  packNpmArtifact,
  readPackedManifest,
  sameJsonDocument,
  stagePackageForPack,
  validateExistingPackInputs,
  validateRepositoryIgnoredInputs,
} from "./npm-pack";
import { assertVersionNotPublishedElsewhere } from "./npm-reconcile";
import { getPublishablePackages } from "./npm-registry";
import { runInContext } from "./run";
import {
  getBuildConfig,
  getPackageSetKey,
  getRepositoryRoot,
  type PreparedNpmPackage,
  type PublishContext,
  type ReleaseSession,
  requireLedger,
} from "./session";

const ARTIFACT_INDEX_WIDTH = 4;

export async function prepareNpmArtifacts(session: ReleaseSession, packages: Package[]): Promise<void> {
  if (session.options.dryRun) return;

  const key = getPackageSetKey(packages);
  if (session.npm.prepared?.key === key) return;

  const ledger = requireLedger(session, "prepare npm artifacts");
  session.npm.prepared = null;
  const publishablePackages = await getPublishablePackages(releaseMembers(packages));
  if (publishablePackages.length === 0) {
    session.npm.prepared = { key, packages: [] };
    return;
  }

  if (publishablePackages.some((pkg) => !ledger.data.artifacts[pkg.name])) {
    await prepareBuildOutputs(session);
  }

  const tempDir = await mkdtemp(join(tmpdir(), "sisyphus-publish-"));
  const preparedPackages: PreparedNpmPackage[] = [];

  try {
    for (const [index, pkg] of publishablePackages.entries()) {
      if (!ledger.data.artifacts[pkg.name]) {
        const artifactPath = join(tempDir, `${String(index).padStart(ARTIFACT_INDEX_WIDTH, "0")}.tgz`);
        await runInContext(() => prepareNpmArtifact(session, pkg, artifactPath), `Failed to prepare ${pkg.name}`);
        await ledger.setArtifact(pkg.name, artifactPath);
      }
      const artifactPath = ledger.resolveArtifactPath(pkg.name);
      resolveNpmAccess(await readPackedManifest(artifactPath));
      await assertRegistryAcceptsVersion(ledger, pkg);
      preparedPackages.push({ artifactPath, pkg });
    }
  } finally {
    await rm(tempDir, { force: true, recursive: true });
  }
  session.npm.prepared = { key, packages: preparedPackages };
}

async function assertRegistryAcceptsVersion(ledger: ReleaseLedger, pkg: Package): Promise<void> {
  if (ledger.data.operations.npm[pkg.name]?.state !== "pending") return;
  const registry = ledger.data.operations.npmRegistries[pkg.name];
  const integrity = ledger.data.artifacts[pkg.name]?.integrity;
  if (!registry || !integrity) return;
  await assertVersionNotPublishedElsewhere(pkg, registry, integrity);
}

async function validatePublishCommitBinding(session: ReleaseSession, commit: string): Promise<void> {
  const data = requireLedger(session, "bind npm artifacts to a release commit").data;
  if (!data.releaseCommit || !data.expectedReleaseTree || commit !== data.releaseCommit) {
    throw new Exit(
      `Publish source does not match the recorded release commit for ${data.id}`,
      data.releaseCommit ? `Check out ${data.releaseCommit} before publishing` : "Resume the release before publishing",
    );
  }
  await validateReleaseCommitCandidate(data, commit);
}

async function assertSourceUnchanged(
  session: ReleaseSession,
  sourceCommit: string,
  message: string,
  hint: string,
): Promise<void> {
  const currentCommit = await getHeadCommit();
  await validatePublishCommitBinding(session, currentCommit);
  const status = await getPublishSourceStatus(await getRepositoryRoot(session));
  if (currentCommit === sourceCommit && status.length === 0) return;
  throw new Exit(message, hint);
}

async function prepareNpmArtifact(session: ReleaseSession, pkg: Package, artifactPath: string): Promise<void> {
  const packageDirectory = dirname(pkg.file);
  const repositoryRoot = await getRepositoryRoot(session);
  let stagingDirectory: string | null = null;
  try {
    const sourceCommit = await getHeadCommit();
    await validatePublishCommitBinding(session, sourceCommit);
    await validatePublishSources(repositoryRoot);
    await validateIgnoredBuildInputs(session);
    const build = getBuildConfig(session);
    await validateExistingPackInputs(pkg, packageDirectory, repositoryRoot, build.matcher);
    if (build.command.length > 0) {
      await runBuildCommand(build.command, packageDirectory, `Failed to build ${pkg.name}`);
    }
    await assertSourceUnchanged(
      session,
      sourceCommit,
      `Package build changed repository source files for ${pkg.name}`,
      "This package was not packed and nothing was published; restore the build changes before retrying",
    );

    const builtText = await readFile(pkg.file, "utf-8");
    const { catalogs, workspaceVersions } = await getPublishContext(session);
    const publishText = renderPublishManifest(builtText, catalogs, workspaceVersions);
    resolveNpmAccess(publishText);
    const publishManifest = JSON.parse(publishText) as { name?: unknown; version?: unknown };
    const expectedVersion = pkg.newVersion ?? pkg.version;
    if (publishManifest.name !== pkg.name || publishManifest.version !== expectedVersion) {
      throw new Error(
        `Packed manifest identity mismatch for ${pkg.name}: expected ${pkg.name}@${expectedVersion}, found ${String(publishManifest.name)}@${String(publishManifest.version)}`,
      );
    }

    stagingDirectory = await stagePackageForPack(pkg, packageDirectory, publishText);
    const packedIdentity = await packNpmArtifact(stagingDirectory, artifactPath);
    if (packedIdentity.name !== pkg.name || packedIdentity.version !== expectedVersion) {
      throw new Exit(
        `Packed artifact identity mismatch for ${pkg.name}: found ${packedIdentity.name}@${packedIdentity.version}`,
        "This package was not recorded and nothing was published",
      );
    }
    if (!sameJsonDocument(publishText, await readPackedManifest(artifactPath))) {
      throw new Exit(
        `Packed manifest does not match the prepared manifest for ${pkg.name}`,
        "This package was not recorded and nothing was published",
      );
    }
    await assertSourceUnchanged(
      session,
      sourceCommit,
      `Package packing changed repository source files for ${pkg.name}`,
      "This package was not recorded and nothing was published; restore the changes before retrying",
    );
  } finally {
    if (stagingDirectory) await rm(stagingDirectory, { force: true, recursive: true });
  }
}

async function validateIgnoredBuildInputs(session: ReleaseSession): Promise<void> {
  if (session.npm.ignoredBuildInputsValidated) return;
  await validateRepositoryIgnoredInputs(await getRepositoryRoot(session), "", getBuildConfig(session).matcher);
  session.npm.ignoredBuildInputsValidated = true;
}

async function prepareBuildOutputs(session: ReleaseSession): Promise<void> {
  if (session.npm.buildOutputsPrepared) return;

  const build = getBuildConfig(session);
  const repositoryRoot = await getRepositoryRoot(session);
  const sourceCommit = await getHeadCommit();

  await validatePublishCommitBinding(session, sourceCommit);
  await validatePublishSources(repositoryRoot);
  await assertBuildOutputsUntracked(repositoryRoot, build.matcher);
  await cleanBuildOutputs(repositoryRoot, "", build.matcher);

  for (const [index, argv] of build.root.entries()) {
    await runBuildCommand(argv, repositoryRoot, `Failed to run release root build command ${index}`);
  }

  if (build.root.length > 0) {
    await assertSourceUnchanged(
      session,
      sourceCommit,
      "Root build changed repository source files",
      "No package was packed and nothing was published; restore the build changes before retrying",
    );
  }

  await validateIgnoredBuildInputs(session);
  session.npm.buildOutputsPrepared = true;
}

async function getPublishContext(session: ReleaseSession): Promise<PublishContext> {
  if (!session.npm.publishContext) {
    const rootManifest = (await Bun.file("package.json").json()) as RootManifest;
    const { packages } = await WorkspaceScanner.scan({
      single: session.config.get("single"),
      units: session.config.get("units"),
    });
    session.npm.publishContext = {
      catalogs: extractCatalogs(rootManifest),
      workspaceVersions: workspaceVersionsFromPackages(packages.values()),
    };
  }
  return session.npm.publishContext;
}
