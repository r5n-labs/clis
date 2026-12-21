import { Exit } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import { ReleaseLedger, type ReleaseLedgerData } from "../release-ledger";
import { validateReleaseCommitCandidate } from "./commit-tree";
import { getHeadCommit, resolveRef } from "./git-state";
import { inspectRemotePush } from "./push-reconcile";
import type { RemoteGitContext } from "./remote-git";
import { claimReleaseLedger } from "./rollback";
import { runInContext } from "./run";
import { withReleaseRunLock } from "./run-lock";
import { type ReleaseRuntime, resolveRepositoryRoot } from "./session";

const ABORT_CLAIM_HINT = `Nothing was discarded; run ${CLI_BIN} roll --resume to reconcile the release`;

export type AbortOutcome = {
  commitDiscarded: boolean;
  deletedTags: string[];
  ledger: ReleaseLedgerData;
  warnings: string[];
};

export async function abortActiveRelease(runtime: ReleaseRuntime): Promise<AbortOutcome> {
  return withReleaseRunLock(() => abortLockedRelease(runtime));
}

async function abortLockedRelease(runtime: ReleaseRuntime): Promise<AbortOutcome> {
  const ledger = await ReleaseLedger.loadActive(process.cwd(), { verifyFiles: false });
  if (!ledger) throw new Exit("No incomplete release found", "Nothing to abort");

  await settleUnappliedPush(ledger, { interactive: runtime.interactive, repositoryRoot: resolveRepositoryRoot });
  if (ledger.hasExternalProgress()) {
    throw new Exit(
      `Release ${ledger.id} already performed external operations`,
      `Run ${CLI_BIN} roll --resume to reconcile; a release whose push, publication or provider release may have reached its destination cannot be aborted`,
    );
  }

  const data = ledger.data;
  const warnings: string[] = [];
  const releaseCommit = await findLocalReleaseCommit(data);
  const discardable = await isDiscardableReleaseCommit(data, releaseCommit, warnings);
  await claimReleaseLedger(ledger, `Cannot abort release ${ledger.id}`, ABORT_CLAIM_HINT);
  const commitDiscarded = discardable && (await discardReleaseCommit(data, releaseCommit));
  const deletedTags = await deleteReleaseTags(data, releaseCommit, warnings);
  await ledger.remove();
  return { commitDiscarded, deletedTags, ledger: data, warnings };
}

async function settleUnappliedPush(ledger: ReleaseLedger, remote: RemoteGitContext): Promise<void> {
  const data = ledger.data;
  const push = data.operations.push;
  if (push?.state !== "started" || hasPublicationProgress(data)) return;

  let landed: number;
  try {
    landed = (await inspectRemotePush(push, remote)).landed.length;
  } catch (error) {
    throw new Exit(
      `Cannot confirm whether release ${data.id} reached ${push.remote}`,
      `Check the connection to the remote, then run ${CLI_BIN} roll --abort again, or run ${CLI_BIN} roll --resume to continue the release`,
      1,
      { cause: error },
    );
  }
  if (landed === 0) await ledger.markPushNotApplied();
}

function hasPublicationProgress(data: ReleaseLedgerData): boolean {
  const operations = [...Object.values(data.operations.npm), ...Object.values(data.operations.providerReleases)];
  return operations.some((operation) => operation.state !== "pending");
}

async function findLocalReleaseCommit(data: ReleaseLedgerData): Promise<string | undefined> {
  if (data.options.publishOnly) return data.baseCommit;
  if (data.releaseCommit) return data.releaseCommit;
  if (!data.expectedReleaseTree) return undefined;

  const head = await getHeadCommit();
  if (head === data.baseCommit) return undefined;
  try {
    await validateReleaseCommitCandidate(data, head);
    return head;
  } catch {
    return undefined;
  }
}

async function isDiscardableReleaseCommit(
  data: ReleaseLedgerData,
  releaseCommit: string | undefined,
  warnings: string[],
): Promise<boolean> {
  if (data.options.publishOnly) return false;
  if (!releaseCommit) {
    warnings.push(
      `No release commit was found, so local file changes since ${data.baseCommit} were kept; restore the release files from that commit if they belong to the abandoned release`,
    );
    return false;
  }

  const head = await getHeadCommit();
  if (head === releaseCommit) return true;
  warnings.push(`Kept release commit ${releaseCommit} because HEAD moved to ${head}; remove it manually if unwanted`);
  return false;
}

async function discardReleaseCommit(data: ReleaseLedgerData, releaseCommit: string | undefined): Promise<boolean> {
  const result = await Bun.$`git reset --quiet --keep ${data.baseCommit}`.quiet().nothrow();
  if (result.exitCode === 0) return true;
  throw new Exit(
    `Cannot discard release commit ${releaseCommit}: ${result.stderr.toString().trim() || `git reset exited with code ${result.exitCode}`}`,
    `Commit or stash local changes to the release files, then run ${CLI_BIN} roll --abort again`,
  );
}

async function deleteReleaseTags(
  data: ReleaseLedgerData,
  releaseCommit: string | undefined,
  warnings: string[],
): Promise<string[]> {
  const deleted: string[] = [];
  for (const tag of data.releaseTags) {
    const ref = `refs/tags/${tag}`;
    const target = await resolveRef(ref);
    if (!target) continue;
    if (target !== releaseCommit) {
      warnings.push(`Kept tag ${tag} because it points to ${target}, not to the release commit`);
      continue;
    }
    await runInContext(() => Bun.$`git update-ref -d ${ref} ${target}`.quiet(), `Failed to delete release tag ${tag}`);
    deleted.push(tag);
  }
  return deleted;
}
