import { Exit } from "@r5n/cli-core";
import { isPrerelease, type Package, parseSemver, type Stone } from "../../domain";
import { createGitProvider, type GitProvider } from "../../providers";
import { createCommitUrl, GitRemoteParser } from "../GitRemoteParser";
import type { ReleaseLedgerProviderReleaseOperation } from "../release-ledger";
import { getProviderRelease } from "./release-notes";
import { getDestinationProvider, verifyRemoteRefs } from "./remote-url";
import { runInContext } from "./run";
import { crossIrreversibleBoundary, getRemoteGit, type ReleaseSession, requireLedger } from "./session";

type ProviderReleaseInput = { notes: string; tag: string; title: string };

export async function getReleaseProvider(session: ReleaseSession): Promise<GitProvider> {
  if (!session.provider) {
    const destination = session.ledger?.data.operations.push?.destination;
    const settings = session.config.get("provider");
    session.provider = await createGitProvider(getDestinationProvider(destination, settings), settings);
  }
  return session.provider;
}

export async function initCommitLinks(session: ReleaseSession): Promise<void> {
  if (session.commitUrlFn !== null) return;
  const destination = session.ledger?.data.operations.push?.destination;
  const settings = session.config.get("provider");
  const info = getDestinationProvider(destination, settings);
  if (info) {
    session.commitUrlFn = createCommitUrl(info);
    return;
  }
  const remoteInfo = await new GitRemoteParser(settings).getRemoteInfo();
  session.commitUrlFn = remoteInfo?.commitUrl ?? null;
}

export async function createProviderReleases(
  session: ReleaseSession,
  stones: Stone[],
  packages: Package[],
): Promise<void> {
  if (session.options.dryRun) return;
  if (packages.length === 0) return;

  await initCommitLinks(session);
  const provider = await getReleaseProvider(session);
  const pushOperation = session.ledger?.data.operations.push;
  if (pushOperation) {
    const tagRefs = pushOperation.refs.filter((ref) => ref.destination.startsWith("refs/tags/"));
    if (tagRefs.length > 0) await verifyRemoteRefs(pushOperation, getRemoteGit(session), tagRefs);
  }

  for (const pkg of packages) {
    const release = getProviderRelease(stones, pkg, session.commitUrlFn);
    const version = parseSemver(pkg.newVersion ?? pkg.version);
    await createProviderRelease(session, provider, pkg.name, release, version !== null && isPrerelease(version));
  }
}

async function createProviderRelease(
  session: ReleaseSession,
  provider: GitProvider,
  packageName: string,
  release: ProviderReleaseInput,
  prerelease: boolean,
): Promise<void> {
  const ledger = requireLedger(session, `create the provider release for ${release.tag}`);
  const operation = ledger.data.operations.providerReleases[packageName];
  if (!operation) throw new Error(`Provider release is not configured for ${packageName}`);
  if (operation.state === "completed") return;

  if (operation.state === "started") {
    await reconcileStartedProviderRelease(session, provider, packageName, operation);
    return;
  }

  await ledger.setPhase("external");
  await ledger.markProviderRelease(packageName, "started");
  crossIrreversibleBoundary(session, `git provider release creation for ${release.tag}`);
  await runInContext(
    () => provider.createRelease({ ...release, prerelease }),
    `Failed to create release for ${release.tag}`,
  );
  await ledger.markProviderRelease(packageName, "completed");
}

async function reconcileStartedProviderRelease(
  session: ReleaseSession,
  provider: GitProvider,
  packageName: string,
  operation: ReleaseLedgerProviderReleaseOperation,
): Promise<void> {
  const existing = await runInContext(
    () => provider.getRelease(operation.tag),
    `Failed to inspect release for ${operation.tag}`,
  );
  if (!existing) {
    throw new Exit(
      `Cannot safely resume provider release ${operation.tag}`,
      "The provider does not confirm the previous creation; inspect the release manually",
    );
  }
  if (
    existing.draft ||
    existing.tag !== operation.tag ||
    existing.title !== operation.title ||
    existing.notes !== operation.notes
  ) {
    throw new Exit(
      `Cannot safely resume provider release ${operation.tag}: existing release does not match`,
      "Do not overwrite the existing release; compare its title and notes with the release ledger",
    );
  }

  await session.ledger?.markProviderRelease(packageName, "completed");
}
