import { Exit } from "@r5n/cli-core";
import { DEFAULT_NPM_TAG } from "../../constants";
import { type Package, releaseMembers, type Stone } from "../../domain";
import type { ReleaseLedgerPackageInput } from "../release-ledger";
import { ReleaseLedger, type ReleaseLedgerData, type ReleaseLedgerRemoteDestination } from "../release-ledger";
import { getCommitTree, validateReleaseCommitCandidate } from "./commit-tree";
import { getHeadCommit, resolveRef, validatePublishSources } from "./git-state";
import { resolveNpmRegistry, resolveReleaseNpmTag } from "./npm-registry";
import { getReleaseProvider, initCommitLinks } from "./provider-release";
import { getProviderRelease } from "./release-notes";
import {
  getCurrentBranchName,
  getDestinationProvider,
  getSinglePushUrl,
  resolvePushRemote,
  resolvePushTarget,
  resolveRemoteDestination,
  validatePushSources,
} from "./remote-url";
import { runInContext } from "./run";
import { getRepositoryRoot, type ReleaseSession } from "./session";

function needsReleaseLedger(session: ReleaseSession, publishOnly: boolean): boolean {
  const { options } = session;
  return options.npm || options.push || options.createRelease || (publishOnly && options.tags);
}

export async function initializeExternalRelease(
  session: ReleaseSession,
  packages: Package[],
  stones: Stone[],
  publishOnly: boolean,
): Promise<void> {
  if (session.options.dryRun || !needsReleaseLedger(session, publishOnly)) return;

  session.ledger = await ReleaseLedger.create({
    options: {
      ...session.options,
      npmTag: session.options.npm ? resolveReleaseNpmTag(packages, session.config.get("tag")) : DEFAULT_NPM_TAG,
      publishOnly,
    },
    packages: packages.flatMap(toLedgerPackages),
    stones,
  });
}

function toLedgerPackages(pkg: Package): ReleaseLedgerPackageInput[] {
  return pkg
    .releaseMembers()
    .map((member) => ({
      file: member.file,
      isPrivate: member.isPrivate,
      name: member.name,
      newVersion: member.newVersion,
      ...(member.name === pkg.name ? {} : { releasedBy: pkg.name }),
      version: member.version,
    }));
}

export async function finalizeExternalRelease(
  session: ReleaseSession,
  packages: Package[],
  stones: Stone[],
): Promise<void> {
  const { ledger } = session;
  if (!ledger) return;
  if (session.options.npm || ledger.data.options.publishOnly) {
    await validatePublishSources(await getRepositoryRoot(session));
  }
  const releaseCommit = await getHeadCommit();
  await ensureExpectedReleaseTree(session, ledger.data, releaseCommit);
  await validateReleaseCommitCandidate(ledger.data, releaseCommit);
  await ledger.setReleaseCommit(releaseCommit);
  await ensureLedgerPlan(session, packages, stones);
}

export async function recoverReleaseCommit(session: ReleaseSession, data: ReleaseLedgerData): Promise<void> {
  const { ledger } = session;
  if (data.releaseCommit || !ledger) return;

  const head = await getHeadCommit();
  if (!data.expectedReleaseTree && !data.options.publishOnly) {
    throw new Exit(
      `Release ${data.id} stopped before its expected release tree was recorded`,
      `No external operation was attempted; inspect the local changes and release ledger manually; delete ${ledger.activePath} to abort the release`,
    );
  }

  if (!data.options.publishOnly && head === data.baseCommit) {
    throw new Exit(
      `Release ${data.id} stopped before its release commit was created`,
      `No external operation was attempted; restore the release-owned files from ${data.baseCommit} and delete ${ledger.activePath} to abort the release`,
    );
  }

  await ensureExpectedReleaseTree(session, data, head);
  await validateReleaseCommitCandidate(ledger.data, head);
  await ledger.setReleaseCommit(head);
}

export async function ensureLedgerPlan(session: ReleaseSession, packages: Package[], stones: Stone[]): Promise<void> {
  const { ledger } = session;
  if (!ledger) return;

  const data = ledger.data;
  await reconcileReleaseTags(session, data);
  if (data.options.npm) {
    for (const pkg of releaseMembers(packages)) {
      if (!data.operations.npm[pkg.name] || data.operations.npmRegistries[pkg.name]) continue;
      await ledger.setNpmRegistry(pkg.name, await resolveNpmRegistry(pkg));
    }
  }

  if (!data.operations.push && (data.options.push || (data.options.publishOnly && data.options.tags))) {
    await configureLedgerPush(session, data);
  }

  if (data.options.createRelease) {
    await initCommitLinks(session);
    for (const pkg of packages) {
      await ledger.configureProviderRelease(pkg.name, getProviderRelease(stones, pkg, session.commitUrlFn));
    }
    await getReleaseProvider(session);
  }
}

export function validateProviderDestination(
  session: ReleaseSession,
  destination: ReleaseLedgerRemoteDestination,
): void {
  if (!session.options.createRelease || getDestinationProvider(destination)) return;
  throw new Exit(
    "Push destination is not a supported git provider repository",
    "Provider releases require GitHub, GitLab, or Bitbucket",
  );
}

async function reconcileReleaseTags(session: ReleaseSession, data: ReleaseLedgerData): Promise<void> {
  if (!session.ledger || !data.options.tags) return;
  if (!data.releaseCommit) throw new Error("Cannot reconcile release tags without a release commit");

  for (const tag of data.releaseTags) {
    const oid = await resolveRef(`refs/tags/${tag}`);
    if (!oid) {
      await runInContext(
        () => Bun.$`git -c tag.gpgSign=false tag -- ${tag} ${data.releaseCommit}`.quiet(),
        `Failed to create tag ${tag}`,
      );
      continue;
    }

    if (oid !== data.releaseCommit) {
      throw new Exit(
        `Release tag ${tag} points to ${oid}, expected ${data.releaseCommit}`,
        "Do not move release tags before the release completes",
      );
    }
  }

  if (!data.tagsReady) await session.ledger.markTagsReady();
}

async function configureLedgerPush(session: ReleaseSession, data: ReleaseLedgerData): Promise<void> {
  const { ledger } = session;
  if (!ledger || !data.releaseCommit) {
    throw new Error("Cannot configure release push without a recorded release commit");
  }

  const releaseCommit = data.releaseCommit;
  const repositoryRoot = () => getRepositoryRoot(session);
  const settings = session.config.get("provider");
  const tagRefs = data.releaseTags.map((tag) => ({
    destination: `refs/tags/${tag}`,
    oid: releaseCommit,
    source: `refs/tags/${tag}`,
  }));

  if (data.options.publishOnly) {
    const remote = await resolvePushRemote(await getCurrentBranchName());
    const destination = await resolveRemoteDestination(await getSinglePushUrl(remote), repositoryRoot, settings);
    validateProviderDestination(session, destination);
    await validatePushSources(tagRefs);
    await ledger.configurePush(remote, destination, tagRefs);
    return;
  }

  const { branch, remote } = await resolvePushTarget();
  const destination = await resolveRemoteDestination(await getSinglePushUrl(remote), repositoryRoot, settings);
  validateProviderDestination(session, destination);
  const branchRef = `refs/heads/${branch}`;
  const refs = [{ destination: branchRef, oid: releaseCommit, source: branchRef }, ...tagRefs];
  await validatePushSources(refs);
  await ledger.configurePush(remote, destination, refs);
}

async function ensureExpectedReleaseTree(
  session: ReleaseSession,
  data: ReleaseLedgerData,
  candidate: string,
): Promise<void> {
  if (data.expectedReleaseTree) return;
  if (!session.ledger || !data.options.publishOnly || candidate !== data.baseCommit) {
    throw new Exit(
      `Release ${data.id} has no recorded expected release tree`,
      "No external operation was attempted; inspect the release state manually",
    );
  }

  await session.ledger.setExpectedReleaseTree(await getCommitTree(data.baseCommit));
}
