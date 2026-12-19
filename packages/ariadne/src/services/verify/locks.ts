import type { Task } from "../../domain/types";
import { hashDifferences } from "../gates";
import { fileHashes, matchingBlobs, runGit, SUCCESS, treeEntries } from "../repo";
import type { TaskHistory } from "./authority";
import { commitPaths, MERGE_PARENTS, mergesOf, remergePaths, remergeSupport } from "./commit-paths";
import type { GateOutcome, VerifyContext } from "./context";
import { shortCommit } from "./record-history";

type BlobBase = { commit: string | null; attested: string | null };
type Blobs = Record<string, string>;
type Comparison = { after: Blobs; base: string; before: Blobs; globs: readonly string[]; target: string };

const NO_BLOB_BASE: BlobBase = { attested: null, commit: null };
const NO_MERGE_BASE = 1;
const LINE_BREAK = "\n";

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
  const fromRef = await takenFromRef(context, { after, base, before, globs, target });
  return hashDifferences(withoutPaths(before, fromRef), withoutPaths(after, fromRef));
}

async function takenFromRef(
  context: VerifyContext,
  { after, base, before, globs, target }: Comparison,
): Promise<ReadonlySet<string>> {
  const upstream = await blobsAt(context, target, globs);
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const same = paths.filter((path) => before[path] !== after[path] && after[path] === upstream[path]);
  if (same.length === 0) return new Set();
  const forks = await mergeBases(context.root, base, target);
  if (forks.length === 0) return new Set();
  const forked = await Promise.all(forks.map((fork) => blobsAt(context, fork, globs)));
  const changedByRef = same.filter((path) => forked.every((blobs) => blobs[path] !== upstream[path]));
  if (changedByRef.length === 0) return new Set();
  const touched = await branchTouched(context.root, [context.window.head, "--not", base, target]);
  return touched === null ? new Set() : new Set(changedByRef.filter((path) => !touched.has(path)));
}

async function mergeBases(root: string, left: string, right: string): Promise<string[]> {
  const result = await runGit(root, ["merge-base", "--all", left, right], {
    allowedExitCodes: [SUCCESS, NO_MERGE_BASE],
  });
  return result.stdout.split(LINE_BREAK).filter((line) => line.length > 0);
}

async function branchTouched(root: string, revisions: readonly string[]): Promise<ReadonlySet<string> | null> {
  const touched = new Set((await commitPaths(root, revisions, "skip")).map(({ path }) => path));
  const merges = await mergesOf(root, revisions);
  if (merges.length === 0) return touched;
  if (merges.some(({ parents }) => parents.length > MERGE_PARENTS)) return null;
  if (!(await remergeSupport(root)).supported) return null;
  for (const { commit } of merges) {
    for (const path of await remergePaths(root, commit)) touched.add(path);
  }
  return touched;
}

function withoutPaths(blobs: Blobs, paths: ReadonlySet<string>): Blobs {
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

async function blobsAt(context: VerifyContext, commit: string, globs: readonly string[]): Promise<Blobs> {
  if (globs.length === 0) return {};
  const known = context.trees.get(commit) ?? treeEntries(context.root, commit);
  context.trees.set(commit, known);
  return matchingBlobs(await known, globs);
}
