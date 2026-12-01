import { explainFailedPush, reconcileReleasePush } from "./push-reconcile";
import { getValidatedPushUrl, performAtomicPush } from "./remote-url";
import { crossIrreversibleBoundary, getRemoteGit, type ReleaseSession, requireLedger } from "./session";

export async function pushReleaseRefs(session: ReleaseSession): Promise<void> {
  const ledger = requireLedger(session, "push release refs");
  const operation = ledger.data.operations.push;
  if (!operation) throw new Error("Release push is not configured");
  if (operation.state === "completed") return;
  const remote = getRemoteGit(session);
  await getValidatedPushUrl(operation, remote.repositoryRoot);

  if (operation.state === "started" && (await reconcileReleasePush(ledger, operation, remote)) === "completed") {
    return;
  }

  await ledger.setPhase("external");
  await ledger.markPush("started");
  crossIrreversibleBoundary(session, "remote push");
  try {
    await performAtomicPush(operation, remote);
  } catch (error) {
    throw await explainFailedPush(ledger, operation, remote, error);
  }
  await ledger.markPush("completed");
}
