import { Exit } from "@r5n/cli-core";
import { validateReleaseCommitCandidate } from "./commit-tree";
import { getHeadCommit, getPublishSourceStatus } from "./git-state";
import { getRepositoryRoot, type ReleaseSession, requireLedger } from "./session";

export async function validatePublishCommitBinding(session: ReleaseSession, commit: string): Promise<void> {
  const data = requireLedger(session, "bind npm artifacts to a release commit").data;
  if (!data.releaseCommit || !data.expectedReleaseTree || commit !== data.releaseCommit) {
    throw new Exit(
      `Publish source does not match the recorded release commit for ${data.id}`,
      data.releaseCommit ? `Check out ${data.releaseCommit} before publishing` : "Resume the release before publishing",
    );
  }
  await validateReleaseCommitCandidate(data, commit);
}

export async function assertSourceUnchanged(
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
