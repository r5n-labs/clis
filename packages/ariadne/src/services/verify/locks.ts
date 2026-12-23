import { matchesAny } from "../../domain/glob";
import type { Task } from "../../domain/types";
import { hashDifferences } from "../gates";
import { changedFilesSince, checkoutHash, fileHashes, matchingBlobs, runGit, SUCCESS, treeEntries } from "../repo";
import { commonAncestor, isAncestor, parentOf } from "../task-history";
import type { TaskHistory } from "./authority";
import { commitPaths, MERGE_PARENTS, mergesOf, remergePaths, remergeSupport } from "./commit-paths";
import type { GateOutcome, VerifyContext } from "./context";
import { isPushedSquash } from "./local";
import { shortCommit } from "./record-history";
import { type Companions, companionScopes, NO_COMPANIONS } from "./scope";

type BlobBase = { commit: string | null; attested: string | null };
type Blobs = Record<string, string>;
type Pair = { before: Blobs; after: Blobs };
type Comparison = { after: Blobs; afterCommit: string; base: string; before: Blobs; globs: readonly string[] };

const NO_BLOB_BASE: BlobBase = { attested: null, commit: null };
const NO_MERGE_BASE = 1;
const LINE_BREAK = "\n";
const ATTESTED_SEPARATOR = "; ";

export async function lockedOutcome(context: VerifyContext, history: TaskHistory, task: Task): Promise<GateOutcome> {
  const globs = task.contract.lock;
  const finish = history.commits?.finished ?? null;
  const squash = finish !== null && (await isPushedSquash(context.root, context.window, history.commits));
  const base = squash ? NO_BLOB_BASE : blobBase(context, history);
  const from = await comparedFrom(context, base.commit, finish);
  const pair =
    finish !== null && squash
      ? await squashPair(context, task, finish, globs)
      : from.commit === null
        ? await hashPair(context, task, finish, globs)
        : await blobPair(context, from.commit, finish ?? context.window.head, globs);
  const companions = globs.length === 0 ? NO_COMPANIONS : await companionScopes(context, history, task.contract.id);
  const counted = (path: string): boolean => !matchesAny(path, companions.scopes);
  const differences = hashDifferences(only(pair.before, counted), only(pair.after, counted));
  const shared = hashDifferences(pair.before, pair.after).length > differences.length;
  const attested = [base.attested, from.attested, shared ? companionNote(history, companions) : null].filter(
    (reason): reason is string => reason !== null,
  );
  const outcome = { current: differences.length === 0, details: differences };
  return attested.length === 0 || globs.length === 0
    ? outcome
    : { ...outcome, attested: attested.join(ATTESTED_SEPARATOR) };
}

async function comparedFrom(context: VerifyContext, base: string | null, finish: string | null): Promise<BlobBase> {
  if (base === null || finish === null || (await isAncestor(context.root, base, finish))) {
    return { attested: null, commit: base };
  }
  const merged = await commonAncestor(context.root, base, finish);
  if (merged === null) return { attested: null, commit: base };
  return {
    attested: `${shortCommit(base)} is not an ancestor of the finishing commit ${shortCommit(finish)}; the locked files are compared from their merge base ${shortCommit(merged)}`,
    commit: merged,
  };
}

function companionNote(history: TaskHistory, companions: Companions): string {
  const squash = shortCommit(history.commits?.finished ?? "");
  return `${squash} starts and finishes ${companions.tasks + 1} tasks; locked paths that a companion's scope holds are not counted`;
}

async function squashPair(context: VerifyContext, task: Task, finish: string, globs: readonly string[]): Promise<Pair> {
  const parent = await parentOf(context.root, finish);
  const before = parent === null ? {} : await blobsAt(context, parent, globs);
  const after = await blobsAt(context, finish, globs);
  const own = new Set([...Object.keys(before), ...Object.keys(after)].filter((path) => before[path] !== after[path]));
  const changed = (path: string): boolean => own.has(path);
  return {
    after: await checkoutHashes(context, finish, only(after, changed), globs),
    before: only(task.record.lockHashes, changed),
  };
}

async function hashPair(
  context: VerifyContext,
  task: Task,
  finish: string | null,
  globs: readonly string[],
): Promise<Pair> {
  const after =
    finish === null
      ? await fileHashes(context.root, globs)
      : await checkoutHashes(context, finish, await blobsAt(context, finish, globs), globs);
  return { after, before: task.record.lockHashes };
}

async function checkoutHashes(
  context: VerifyContext,
  finish: string,
  blobs: Blobs,
  globs: readonly string[],
): Promise<Blobs> {
  const { root } = context;
  if (Object.keys(blobs).length === 0) return {};
  const working = await fileHashes(root, globs);
  const differing = new Set(await changedFilesSince(root, finish));
  const hashes: Blobs = {};
  for (const [path, blob] of Object.entries(blobs)) {
    const kept = differing.has(path) ? undefined : working[path];
    hashes[path] = kept ?? (await checkoutHash(root, path, blob));
  }
  return hashes;
}

async function blobPair(
  context: VerifyContext,
  base: string,
  afterCommit: string,
  globs: readonly string[],
): Promise<Pair> {
  const { mode, target } = context.window;
  const before = await blobsAt(context, base, globs);
  const after = await blobsAt(context, afterCommit, globs);
  if (mode !== "base" || target === null) return { after, before };
  const fromRef = await takenFromRef(context, target, { after, afterCommit, base, before, globs });
  return { after: withoutPaths(after, fromRef), before: withoutPaths(before, fromRef) };
}

async function takenFromRef(
  context: VerifyContext,
  target: string,
  { after, afterCommit, base, before, globs }: Comparison,
): Promise<ReadonlySet<string>> {
  const merged = await commonAncestor(context.root, afterCommit, target);
  if (merged === null) return new Set();
  const upstream = await blobsAt(context, merged, globs);
  const paths = [...new Set([...Object.keys(before), ...Object.keys(after)])];
  const same = paths.filter((path) => before[path] !== after[path] && after[path] === upstream[path]);
  if (same.length === 0) return new Set();
  const forks = await mergeBases(context.root, base, target);
  if (forks.length === 0) return new Set();
  const forked = await Promise.all(forks.map((fork) => blobsAt(context, fork, globs)));
  const changedByRef = same.filter((path) => forked.every((blobs) => blobs[path] !== upstream[path]));
  if (changedByRef.length === 0) return new Set();
  const touched = await branchTouched(context.root, [afterCommit, "--not", base, target]);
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
  return only(blobs, (path) => !paths.has(path));
}

function only(blobs: Blobs, kept: (path: string) => boolean): Blobs {
  return Object.fromEntries(Object.entries(blobs).filter(([path]) => kept(path)));
}

function blobBase(context: VerifyContext, history: TaskHistory): BlobBase {
  const { authority, base, commits, frozen } = history;
  const local = context.window.mode === "local" && commits === null;
  if (local || authority === null || frozen.amended || frozen.base === null) return NO_BLOB_BASE;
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
