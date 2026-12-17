import type { Task } from "../../domain/types";
import { hashDifferences } from "../gates";
import { fileHashes, matchingBlobs, treeEntries } from "../repo";
import { hasCommit } from "../task-history";
import type { TaskHistory } from "./authority";
import type { GateOutcome, VerifyContext } from "./context";

export async function lockedOutcome(context: VerifyContext, history: TaskHistory, task: Task): Promise<GateOutcome> {
  const globs = task.contract.lock;
  const base = await blobBase(context, history);
  const differences =
    base === null
      ? hashDifferences(task.record.lockHashes, await fileHashes(context.root, globs))
      : hashDifferences(await blobsAt(context, base, globs), await blobsAt(context, context.window.head, globs));
  return { current: differences.length === 0, details: differences };
}

async function blobBase(context: VerifyContext, history: TaskHistory): Promise<string | null> {
  const { base, amended } = history.frozen;
  if (context.window.mode === "local" || history.authority === null || amended || base === null) return null;
  return (await hasCommit(context.root, base)) ? base : null;
}

async function blobsAt(
  context: VerifyContext,
  commit: string,
  globs: readonly string[],
): Promise<Record<string, string>> {
  if (globs.length === 0) return {};
  const known = context.trees.get(commit) ?? treeEntries(context.root, commit);
  context.trees.set(commit, known);
  return matchingBlobs(await known, globs);
}
