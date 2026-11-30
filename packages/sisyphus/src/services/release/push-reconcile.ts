import { Exit } from "@r5n/cli-core";
import { CLI_BIN } from "../../constants";
import type { ReleaseLedger, ReleaseLedgerPushOperation } from "../release-ledger";
import { type RemoteGitContext, runRemoteGit } from "./remote-git";
import { getValidatedPushUrl, performAtomicPush, readRemoteRefs } from "./remote-url";

const NOT_ANCESTOR_EXIT_CODE = 1;

export const PUSH_NOT_APPLIED = "ReleasePushNotApplied";

export const PUSH_NOT_APPLIED_HINT = `No release ref reached the remote. Run ${CLI_BIN} roll --abort to discard the release commit and tags, update the branch and roll again; or fix the remote and run ${CLI_BIN} roll --resume to retry the push`;

type PushRef = ReleaseLedgerPushOperation["refs"][number];

export type RemotePushState = { diverged: PushRef[]; landed: PushRef[]; pending: PushRef[] };

export type ReconciledPush = "completed" | "not-applied";

export async function inspectRemotePush(
  operation: ReleaseLedgerPushOperation,
  remote: RemoteGitContext,
): Promise<RemotePushState> {
  const remoteRefs = await readRemoteRefs(operation, operation.refs, remote);
  const state: RemotePushState = { diverged: [], landed: [], pending: [] };

  for (const ref of operation.refs) {
    const remoteOid = remoteRefs.get(ref.destination);
    if (remoteOid === ref.oid) {
      state.landed.push(ref);
      continue;
    }
    if (!remoteOid) {
      state.pending.push(ref);
      continue;
    }
    if (ref.destination.startsWith("refs/heads/")) {
      await fetchMissingCommit(remoteOid, operation, remote);
      if (await isAncestor(ref.oid, remoteOid)) {
        state.landed.push(ref);
        continue;
      }
      if (await isAncestor(remoteOid, ref.oid)) {
        state.pending.push(ref);
        continue;
      }
    }
    state.diverged.push(ref);
  }

  return state;
}

export async function reconcileReleasePush(
  ledger: ReleaseLedger,
  operation: ReleaseLedgerPushOperation,
  remote: RemoteGitContext,
): Promise<ReconciledPush> {
  const state = await inspectRemotePush(operation, remote);

  if (state.landed.length === 0) {
    await ledger.markPushNotApplied();
    if (state.diverged.length > 0) throw createPushNotAppliedError(operation, describeDiverged(state.diverged));
    return "not-applied";
  }

  const [diverged] = state.diverged;
  if (diverged) {
    throw new Exit(
      `Cannot safely resume remote push: ${diverged.destination} is not at ${diverged.oid}`,
      "Part of the release push reached the remote and a ref has diverged since; inspect the remote refs manually before resuming",
    );
  }

  if (state.pending.length > 0) await performAtomicPush({ ...operation, refs: state.pending }, remote);
  await ledger.markPush("completed");
  return "completed";
}

export async function explainFailedPush(
  ledger: ReleaseLedger,
  operation: ReleaseLedgerPushOperation,
  remote: RemoteGitContext,
  error: unknown,
): Promise<unknown> {
  let state: RemotePushState;
  try {
    state = await inspectRemotePush(operation, remote);
  } catch (inspectionError) {
    return new AggregateError(
      [error, inspectionError],
      "The release push failed and the remote refs could not be inspected afterwards",
    );
  }
  if (state.landed.length > 0) return error;

  await ledger.markPushNotApplied();
  return createPushNotAppliedError(operation, `Remote ${operation.remote} rejected the release push`, error);
}

export function createPushNotAppliedError(
  operation: ReleaseLedgerPushOperation,
  message: string,
  cause?: unknown,
): Exit {
  return new Exit(`${message}; no release ref reached ${operation.remote}`, PUSH_NOT_APPLIED_HINT, 1, {
    cause,
    tag: PUSH_NOT_APPLIED,
  });
}

function describeDiverged(refs: readonly PushRef[]): string {
  return `Remote refs diverged from the release: ${refs.map((ref) => ref.destination).join(", ")}`;
}

async function fetchMissingCommit(
  oid: string,
  operation: ReleaseLedgerPushOperation,
  remote: RemoteGitContext,
): Promise<void> {
  const exists = await Bun.$`git cat-file -e ${`${oid}^{commit}`}`.quiet().nothrow();
  if (exists.exitCode === 0) return;

  const pushUrl = await getValidatedPushUrl(operation, remote.repositoryRoot);
  await runRemoteGit(
    ["fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", pushUrl, oid],
    { interactive: remote.interactive },
    "Failed to inspect the remote branch ancestry",
  );
}

async function isAncestor(ancestor: string, descendant: string): Promise<boolean> {
  const result = await Bun.$`git merge-base --is-ancestor ${ancestor} ${descendant}`.quiet().nothrow();
  if (result.exitCode === 0) return true;
  if (result.exitCode === NOT_ANCESTOR_EXIT_CODE) return false;
  throw new Error(`Failed to inspect remote branch ancestry: ${result.stderr.toString().trim()}`);
}
