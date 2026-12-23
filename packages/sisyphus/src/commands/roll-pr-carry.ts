import { mkdtempSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { type ConfigManager, color, Exit, FAILURE_EXIT_CODE, log } from "@r5n/cli-core";
import { CLI_BIN } from "../constants";
import type { Stone } from "../domain";
import { isStaleReleaseError, loadPreparedRelease, RELEASE_NOT_PREPARED_TAG, StoneManager } from "../services";
import { runRemoteGit } from "../services/release/remote-git";
import { runInContext } from "../services/release/run";
import type { CurrentRelease, SisyphusConfig } from "../types";
import { createSisyphusConfig } from "./config";
import { RELEASE_BRANCH, RELEASE_PR_TITLE_PREFIX, shortCommit, type UnpublishedRelease } from "./roll-pr-body";

export type CarriedRelease = UnpublishedRelease & { stones: Stone[] };

export type CarryCheckout = { baseBranch: string; cutCommit: string; interactive: boolean; root: string };

type ReleaseFiles = { archive: string; config: string; location: string; pending: string };

type CarryContext = { checkout: CarryCheckout; current: CurrentRelease; files: ReleaseFiles };

const COMMIT_NOT_FOUND_TAG = "ReleaseCommitNotFound";
const UNREADABLE_TAG = "UnpublishedReleaseUnreadable";
const TAG_REF_PREFIX = "refs/tags/";
const LS_REMOTE_REF_FIELD = 1;
const MISSING_REVISION_EXIT_CODE = 1;
const GITLINK_MODE = "160000";
const WORKTREE_PREFIX = "sisyphus-release-";
const PARENT_DIRECTORY_PREFIX = "../";

export async function findUnpublishableRelease(
  config: ConfigManager<SisyphusConfig>,
  checkout: CarryCheckout,
): Promise<CarriedRelease | undefined> {
  const current = config.get("currentRelease");
  const tagged = config.get("release").tags;
  if (!current) return undefined;

  const packages = Object.entries(current.packages).map(([name, { newVersion }]) => ({ name, version: newVersion }));
  if (tagged && (await areTagsOnOrigin(packages, current.timestamp, checkout))) return undefined;

  const context: CarryContext = { checkout, current, files: locateReleaseFiles(config, current.timestamp, checkout) };
  const commit = await findAddingCommit(checkout.cutCommit, context);
  const reason = await judgeAt(commit, context);
  if (!reason || (await isPublishableElsewhere(commit, context))) return undefined;

  const stones = await readArchivedStones(config, context);
  log.warn(
    color.yellow(
      `${shortCommit(commit)} merged ${packages.map(({ name, version }) => `${name}@${version}`).join(", ")} after ${checkout.baseBranch} moved past its cut, so it can never be published (${reason}); carrying its stones into this release`,
    ),
  );
  return { commit, packages, reason, stones, timestamp: current.timestamp };
}

function locateReleaseFiles(
  config: ConfigManager<SisyphusConfig>,
  timestamp: string,
  checkout: CarryCheckout,
): ReleaseFiles {
  const cwd = realpathSync(process.cwd());
  const stones = new StoneManager(config);
  const [, pending] = stones.getStoragePaths();
  return {
    archive: relative(process.cwd(), stones.getArchivePath(timestamp)),
    config: relative(cwd, physicalPath(config.path)),
    location: relative(realpathSync(checkout.root), cwd),
    pending: relative(process.cwd(), pending),
  };
}

function physicalPath(path: string): string {
  const absolute = resolve(path);
  return join(realpathSync(dirname(absolute)), basename(absolute));
}

async function areTagsOnOrigin(
  packages: readonly { name: string; version: string }[],
  timestamp: string,
  checkout: CarryCheckout,
): Promise<boolean> {
  if (packages.length === 0) return false;

  const refs = packages.map(({ name, version }) => `${TAG_REF_PREFIX}${name}@${version}`);
  const result = await runRemoteGit(
    ["ls-remote", "--refs", "origin", ...refs],
    { interactive: checkout.interactive },
    `Failed to list the release tags of ${timestamp} on origin`,
  );
  const listed = new Set(
    result.stdout
      .toString()
      .split("\n")
      .map((line) => line.split("\t")[LS_REMOTE_REF_FIELD]?.trim()),
  );
  return refs.every((ref) => listed.has(ref));
}

async function findAddingCommit(start: string, { checkout, current, files }: CarryContext): Promise<string> {
  const result = await runInContext(
    () =>
      Bun.$`git --literal-pathspecs log --first-parent -m --reverse --format=%H --diff-filter=A ${start} -- ${files.archive}`.quiet(),
    `Failed to find the commit that merged release ${current.timestamp}`,
  );
  const [commit] = result.stdout.toString().split("\n").filter(Boolean);
  if (commit && (await hasFirstParent(commit))) return commit;

  const base = checkout.baseBranch;
  throw new Exit(
    `Cannot find the commit that merged release ${current.timestamp}`,
    `Fetch the full history of ${base} (git fetch --unshallow origin ${base}), or remove currentRelease from ${files.config} on ${base} to drop that release`,
    FAILURE_EXIT_CODE,
    { tag: COMMIT_NOT_FOUND_TAG },
  );
}

async function findMergedFrom(commit: string, context: CarryContext): Promise<string[]> {
  const parents = await readGit(["rev-list", "--parents", "-n", "1", commit], "Failed to read the parents");
  const [, ...otherParents] = parents.split(" ");
  if (otherParents.length === 0) return [];
  const subject = await readGit(["log", "-1", "--format=%s", commit], "Failed to read the subject");
  if (isReleaseBranchMerge(subject)) return [];

  const found: string[] = [];
  for (const parent of otherParents) {
    if (!(await holdsArchive(parent, context.files))) continue;
    const adder = await findAddingCommit(parent, context);
    found.push(adder, ...(await findMergedFrom(adder, context)));
  }
  return [...new Set(found)].filter((other) => other !== commit);
}

function isReleaseBranchMerge(subject: string): boolean {
  return subject.includes(RELEASE_BRANCH) || subject.startsWith(RELEASE_PR_TITLE_PREFIX);
}

async function readGit(args: readonly string[], context: string): Promise<string> {
  const result = await runInContext(() => Bun.$`git ${args}`.quiet(), `${context} of ${args.at(-1)}`);
  return result.stdout.toString().trim();
}

async function holdsArchive(commit: string, files: ReleaseFiles): Promise<boolean> {
  const path = files.archive.startsWith(PARENT_DIRECTORY_PREFIX) ? files.archive : `./${files.archive}`;
  return revisionExists(`${commit}:${path}`);
}

async function hasFirstParent(commit: string): Promise<boolean> {
  return revisionExists(`${commit}^1`);
}

async function revisionExists(revision: string): Promise<boolean> {
  const result = await Bun.$`git rev-parse --verify --quiet ${revision}`.quiet().nothrow();
  if (result.exitCode === 0) return true;
  if (result.exitCode === MISSING_REVISION_EXIT_CODE) return false;

  const detail = result.stderr.toString().trim() || `git exited with ${result.exitCode}`;
  throw new Error(`Failed to read ${revision}: ${detail}`);
}

async function isPublishableElsewhere(commit: string, context: CarryContext): Promise<boolean> {
  for (const other of await findMergedFrom(commit, context)) {
    if (await judgeAt(other, context)) continue;
    warnTakenForPullMerge(commit, other, context);
    return true;
  }
  return false;
}

function warnTakenForPullMerge(commit: string, other: string, { checkout, current, files }: CarryContext): void {
  const merge = shortCommit(commit);
  log.warn(
    color.yellow(
      `${merge} took release ${current.timestamp} in from another line, whose commit ${shortCommit(other)} could publish it, so ${merge} is taken for a pull merge after a sound release and the release is not carried; if publish-only refuses it at ${merge}, copy the stones in ${files.archive} to ${files.pending} and remove currentRelease from ${files.config} on ${checkout.baseBranch}, so that the next release PR carries them`,
    ),
  );
}

async function judgeAt(commit: string, context: CarryContext): Promise<string | undefined> {
  const directory = await addReleaseWorktree(commit, context);
  try {
    await checkOutSubmodules(directory, commit, context);
    const location = join(directory, context.files.location);
    return await inDirectory(location, () => judge(join(location, context.files.config), context));
  } finally {
    await runInContext(
      () => Bun.$`git worktree remove --force ${directory}`.quiet(),
      `Failed to remove the worktree ${directory} of ${shortCommit(commit)}`,
    );
  }
}

async function addReleaseWorktree(commit: string, { current }: CarryContext): Promise<string> {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), WORKTREE_PREFIX)));
  try {
    await runInContext(
      () => Bun.$`git worktree add -q --detach ${directory} ${commit}`.quiet(),
      `Failed to check out ${shortCommit(commit)}, which merged release ${current.timestamp}, into ${directory}`,
    );
    return directory;
  } catch (error) {
    await rm(directory, { force: true, recursive: true });
    throw error;
  }
}

async function checkOutSubmodules(directory: string, commit: string, { checkout, current }: CarryContext) {
  const index = await runInContext(
    () => Bun.$`git ls-files --stage -z`.cwd(directory).quiet(),
    `Failed to list the files of ${shortCommit(commit)}`,
  );
  const records = index.stdout.toString().split("\0");
  if (!records.some((record) => record.startsWith(`${GITLINK_MODE} `))) return;

  await runRemoteGit(
    ["submodule", "update", "--init", "--recursive"],
    { cwd: directory, interactive: checkout.interactive },
    `Failed to check out the submodules of ${shortCommit(commit)}, which merged release ${current.timestamp}`,
  );
}

async function inDirectory<T>(directory: string, run: () => Promise<T>): Promise<T> {
  const original = process.cwd();
  process.chdir(directory);
  try {
    return await run();
  } finally {
    process.chdir(original);
  }
}

async function judge(configPath: string, context: CarryContext): Promise<string | undefined> {
  try {
    await loadPreparedRelease(createSisyphusConfig(configPath));
    return undefined;
  } catch (error) {
    if (isStaleReleaseError(error)) return error._tag;
    if (error instanceof Exit && error._tag === RELEASE_NOT_PREPARED_TAG) throw unreadable(context, error);
    throw error;
  }
}

async function readArchivedStones(config: ConfigManager<SisyphusConfig>, context: CarryContext): Promise<Stone[]> {
  const { current, files } = context;
  const stones = await new StoneManager(config)
    .getReleasedStones(current.timestamp, current.stoneIds)
    .catch((error: unknown) => {
      throw unreadable(context, error);
    });
  if (stones.length > 0) return stones;

  throw unreadable(context, new Error(`The archive ${files.archive} holds no stones`));
}

function unreadable({ checkout, current, files }: CarryContext, cause: unknown): Exit {
  const base = checkout.baseBranch;
  return new Exit(
    `Release ${current.timestamp} can never be published and its archived stones cannot be read`,
    `Restore ${files.archive} on ${base} so that it holds exactly the stones ${current.stoneIds.join(", ")}, or remove currentRelease from ${files.config} on ${base} to drop that release, then run ${CLI_BIN} roll --pr again`,
    FAILURE_EXIT_CODE,
    { cause, tag: UNREADABLE_TAG },
  );
}
