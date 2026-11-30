import { Exit } from "@r5n/cli-core";
import {
  getHeadCommit,
  getHeadReference,
  resolveRef,
  toLiteralPathspec,
  unstageOwnedPaths,
  updateRollbackRefs,
} from "./git-state";
import { runInContext } from "./run";
import { getRepositoryRoot, hasCrossedIrreversibleBoundary, type ReleaseSession } from "./session";

const PRESERVED_HINT = "Local release state and the recovery ledger were preserved";

export async function rollbackRelease(session: ReleaseSession, removeLedger: boolean): Promise<boolean> {
  if (hasCrossedIrreversibleBoundary(session)) return false;
  await validateRollbackState(session);

  const { local } = session;
  session.npm.prepared = null;
  await updateRollbackRefs(local.createdCommit, local.createdTags, local.createdTagTargets, () =>
    getRepositoryRoot(session),
  );

  if (local.commitCreated) {
    if (local.ownedPaths) await unstageOwnedPaths(local.ownedPaths);
    local.commitCreated = false;
    local.createdCommit = null;
  }

  local.createdTags = [];
  local.createdTagTargets.clear();

  await session.changelogGenerator.rollback();
  await session.packageUpdater.rollback();
  if (removeLedger) await removeReleaseLedger(session);
  return true;
}

export async function removeReleaseLedger(session: ReleaseSession): Promise<void> {
  if (!session.ledger) return;
  await session.ledger.remove();
  session.ledger = null;
}

async function validateRollbackState(session: ReleaseSession): Promise<void> {
  const { local } = session;
  if (local.rollbackBlockedReason) {
    throw new Exit(`Cannot roll back release because ${local.rollbackBlockedReason}`, PRESERVED_HINT);
  }
  if (local.commitCreated && !local.createdCommit) {
    throw new Exit("Cannot identify the release commit for rollback", PRESERVED_HINT);
  }
  if (local.commitCreated && local.createdCommit) {
    const [head, headReference] = await Promise.all([getHeadCommit(), getHeadReference()]);
    if (head !== local.createdCommit.oid || headReference !== local.createdCommit.ref) {
      throw new Exit(
        `Cannot roll back release commit because HEAD changed from ${local.createdCommit.oid}`,
        PRESERVED_HINT,
      );
    }
  }

  if (local.commitCreated && local.ownedPaths) {
    const pathspecs = local.ownedPaths.map((path) => toLiteralPathspec(path));
    const status = await runInContext(
      () => Bun.$`git status --porcelain=v1 -z --untracked-files=all -- ${pathspecs}`.quiet(),
      "Failed to inspect release files before rollback",
    );
    if (status.stdout.length > 0) {
      throw new Exit(
        "Cannot roll back release because release-owned files changed after commit creation",
        PRESERVED_HINT,
      );
    }
  }

  for (const tag of local.createdTags) {
    const expectedTarget = local.createdTagTargets.get(tag);
    const currentTarget = await resolveRef(`refs/tags/${tag}`);
    if (!expectedTarget || currentTarget !== expectedTarget) {
      throw new Exit(`Cannot roll back release because tag ${tag} changed after creation`, PRESERVED_HINT);
    }
  }
}
