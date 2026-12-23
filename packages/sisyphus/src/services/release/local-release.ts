import { Exit } from "@r5n/cli-core";
import { type Package, releaseMembers, type Stone } from "../../domain";
import { formatCommitMessage, getCommitAuthorArg, getCommitterEnv } from "./commit-meta";
import {
  validateCommitParent,
  validateCommitTree,
  validateReleaseCommitCandidate,
  writeExpectedReleaseTree,
} from "./commit-tree";
import {
  getHeadCommit,
  getHeadReference,
  getOwnedMutationFingerprint,
  toLiteralPathspec,
  unstageOwnedPaths,
} from "./git-state";
import { runInContext } from "./run";
import { getOwnedPaths, getRepositoryRoot, type ReleaseSession } from "./session";

export function formatReleaseTag(pkg: Package): string {
  return `${pkg.name}@${pkg.newVersion ?? pkg.version}`;
}

export async function createReleaseCommit(
  session: ReleaseSession,
  stone: Stone,
  packages: Package[],
  originalStones: Stone[],
): Promise<void> {
  if (session.options.dryRun) return;

  const commitConfig = session.config.get("commit");
  const ownedPaths = await getOwnedPaths(session, packages, originalStones);
  const pathspecs = ownedPaths.map((path) => toLiteralPathspec(path));
  const message = formatCommitMessage(commitConfig, session.config.get("changelog"), stone, originalStones, packages);
  const authorArg = getCommitAuthorArg(commitConfig);
  const baseCommit = session.ledger?.data.baseCommit ?? (await getHeadCommit());
  const headReference = await getHeadReference();
  let expectedReleaseTree: string | undefined;
  let stagedState: string | undefined;

  try {
    await runInContext(() => Bun.$`git add -A -- ${pathspecs}`.quiet(), "Failed to stage release files");
    if ((await getHeadCommit()) !== baseCommit) {
      throw new Exit(
        "Release base commit changed before commit creation",
        "Restart the release from the intended branch",
      );
    }
    expectedReleaseTree = await writeExpectedReleaseTree(baseCommit, ownedPaths, await getRepositoryRoot(session));
    await session.ledger?.setExpectedReleaseTree(expectedReleaseTree);
    stagedState = await getOwnedMutationFingerprint(ownedPaths);
    await runInContext(
      () =>
        Bun.$`git commit --only ${authorArg} -m ${message} -- ${pathspecs}`.env(getCommitterEnv(commitConfig)).quiet(),
      "Failed to create commit",
    );
    session.local.commitCreated = true;
  } catch (error) {
    await restoreIndexAfterFailedCommit(session, ownedPaths, stagedState, error);
    throw error;
  }

  const releaseCommit = await getHeadCommit();
  session.local.createdCommit = { baseCommit, oid: releaseCommit, ref: headReference };
  if (!expectedReleaseTree) throw new Error("Expected release tree was not recorded before commit");
  if (session.ledger) {
    await validateReleaseCommitCandidate(session.ledger.data, releaseCommit);
    return;
  }

  await validateCommitParent(releaseCommit, baseCommit);
  await validateCommitTree(releaseCommit, expectedReleaseTree);
}

async function restoreIndexAfterFailedCommit(
  session: ReleaseSession,
  ownedPaths: string[],
  stagedState: string | undefined,
  error: unknown,
): Promise<void> {
  if (stagedState) {
    let currentState: string;
    try {
      currentState = await getOwnedMutationFingerprint(ownedPaths);
    } catch (inspectionError) {
      session.local.rollbackBlockedReason = "release files could not be verified after commit failure";
      throw new AggregateError([error, inspectionError], "Commit failed and release files could not be verified");
    }
    if (currentState !== stagedState) {
      session.local.rollbackBlockedReason = "release-owned files changed while commit hooks ran";
      throw new AggregateError([error], "Commit failed after a hook changed release-owned files");
    }
  }
  try {
    await unstageOwnedPaths(ownedPaths);
  } catch (cleanupError) {
    throw new AggregateError([error, cleanupError], "Commit and index cleanup failed");
  }
}

export async function createReleaseTags(session: ReleaseSession, packages: Package[]): Promise<void> {
  if (session.options.dryRun) return;

  const target = await getHeadCommit();
  for (const pkg of releaseMembers(packages)) {
    const tagName = formatReleaseTag(pkg);
    await runInContext(
      () => Bun.$`git -c tag.gpgSign=false tag -- ${tagName}`.quiet(),
      `Failed to create tag ${tagName}`,
    );
    session.local.createdTags.push(tagName);
    session.local.createdTagTargets.set(tagName, target);
  }
}
