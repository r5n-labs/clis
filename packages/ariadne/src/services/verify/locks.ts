import type { Task } from "../../domain/types";
import { hashDifferences } from "../gates";
import { fileHashes, matchingBlobs, treeEntries } from "../repo";
import type { TaskHistory } from "./authority";
import { commitPaths } from "./commit-paths";
import type { GateOutcome, VerifyContext } from "./context";
import { shortCommit } from "./record-history";

type BlobBase = { commit: string | null; attested: string | null };

const NO_BLOB_BASE: BlobBase = { attested: null, commit: null };

export async function lockedOutcome(context: VerifyContext, history: TaskHistory, task: Task): Promise<GateOutcome> {
  const globs = task.contract.lock;
  const base = blobBase(context, history);
  const differences =
    base.commit === null
      ? hashDifferences(task.record.lockHashes, await fileHashes(context.root, globs))
      : await blobDifferences(context, base.commit, globs);
  const outcome = { current: differences.length === 0, details: differences };
  return base.attested === null || globs.length === 0 ? outcome : { ...outcome, attested: base.attested };
}

async function blobDifferences(context: VerifyContext, base: string, globs: readonly string[]): Promise<string[]> {
  const { head, mode, target } = context.window;
  const before = await blobsAt(context, base, globs);
  const after = await blobsAt(context, head, globs);
  if (mode !== "base" || target === null) return hashDifferences(before, after);
  const upstream = await blobsAt(context, target, globs);
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const taken = paths.filter((path) => before[path] !== after[path] && after[path] === upstream[path]);
  if (taken.length === 0) return hashDifferences(before, after);
  const touched = new Set(
    (await commitPaths(context.root, [head, "--not", base, target], "skip")).map(({ path }) => path),
  );
  const fromRef = new Set(taken.filter((path) => !touched.has(path)));
  return hashDifferences(withoutPaths(before, fromRef), withoutPaths(after, fromRef));
}

function withoutPaths(blobs: Record<string, string>, paths: ReadonlySet<string>): Record<string, string> {
  return Object.fromEntries(Object.entries(blobs).filter(([path]) => !paths.has(path)));
}

function blobBase(context: VerifyContext, history: TaskHistory): BlobBase {
  const { authority, base, frozen } = history;
  if (context.window.mode === "local" || authority === null || frozen.amended || frozen.base === null) {
    return NO_BLOB_BASE;
  }
  if (base.missing === null) return { attested: base.older, commit: base.commit };
  const compared = base.standIn ?? `the lock hashes of the record at ${shortCommit(authority.commit)}`;
  return { attested: `${base.missing}; the locked files are compared with ${compared}`, commit: base.commit };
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
