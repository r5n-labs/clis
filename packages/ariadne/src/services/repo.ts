import { copyFileSync, existsSync, lstatSync, mkdtempSync, readFileSync, readlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { matchesAny } from "../domain/glob";
import { sha256Hex } from "../domain/hash";

export type GitOutput = { exitCode: number; stdout: string; stderr: string };

type GitOptions = { env?: Record<string, string>; allowedExitCodes?: readonly number[] };
type BaseWorktree = { directory: string; admin: string | null };

const NUL = "\0";
const SUCCESS = 0;
const NOT_A_REPOSITORY = 128;
const FATAL = 128;
const VERIFY_MISSING = 1;
const CONFIG_UNSET = 1;
const NO_MERGE_BASE = 1;
const BASE_WORKTREE_PREFIX = "ari-base-";
const TEMPORARY_INDEX_PREFIX = "ari-index-";
const WITHOUT_HOOKS = ["-c", "core.hooksPath=/dev/null"];
const WORKTREE_FIELD = "worktree ";
const BARE_FIELD = "bare";
const PRUNABLE_FIELD = "prunable";
const ERROR_PREFIX = /^(?:error|fatal): /;

export async function runGit(cwd: string, args: readonly string[], options: GitOptions = {}): Promise<GitOutput> {
  const argv = ["git", "--no-optional-locks", ...args];
  const child = spawnGit(argv, cwd, options.env);
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const allowed = options.allowedExitCodes ?? [SUCCESS];
  if (allowed.includes(exitCode)) return { exitCode, stderr, stdout };
  const reason = stderr.trim() || stdout.trim() || "no output";
  throw new Error(`git ${args.join(" ")} failed in ${cwd} with exit code ${exitCode}: ${reason}`);
}

export async function repositoryRoot(cwd: string): Promise<string> {
  const result = await runGit(cwd, ["rev-parse", "--show-toplevel"], { allowedExitCodes: [SUCCESS, NOT_A_REPOSITORY] });
  if (result.exitCode !== SUCCESS) {
    throw new Exit(`${cwd} is not inside a git working tree`, "Run ari from inside a git repository");
  }
  return result.stdout.trim();
}

export async function gitPath(root: string, relative: string): Promise<string> {
  const result = await runGit(root, ["rev-parse", "--git-path", relative]);
  return resolve(root, result.stdout.trim());
}

export async function headCommit(root: string): Promise<string> {
  const result = await runGit(root, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], {
    allowedExitCodes: [SUCCESS, VERIFY_MISSING],
  });
  if (result.exitCode !== SUCCESS) {
    throw new Exit("The repository has no commits yet", "Make a first commit, then run the command again");
  }
  return result.stdout.trim();
}

export async function gitUserName(root: string): Promise<string | null> {
  const result = await runGit(root, ["config", "user.name"], { allowedExitCodes: [SUCCESS, CONFIG_UNSET] });
  const name = result.stdout.trim();
  return result.exitCode === SUCCESS && name.length > 0 ? name : null;
}

export async function changedFilesSince(root: string, base: string): Promise<string[]> {
  const unstaged = await runGit(root, ["diff", "--name-only", "--no-renames", "-z", base, "--"]);
  const staged = await runGit(root, ["diff", "--cached", "--name-only", "--no-renames", "-z", base, "--"]);
  const untracked = await runGit(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  return uniqueSorted([unstaged, staged, untracked].flatMap((result) => splitNul(result.stdout)));
}

export async function resolveCommit(root: string, ref: string): Promise<string> {
  const result = await runGit(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`], {
    allowedExitCodes: [SUCCESS, VERIFY_MISSING],
  });
  if (result.exitCode !== SUCCESS) {
    throw new Exit(`"${ref}" does not name a commit`, "Pass a branch, tag or commit that this repository has");
  }
  return result.stdout.trim();
}

export async function mergeBase(root: string, left: string, right: string): Promise<string> {
  const result = await runGit(root, ["merge-base", left, right], { allowedExitCodes: [SUCCESS, NO_MERGE_BASE] });
  if (result.exitCode !== SUCCESS) {
    throw new Exit(`${left} and ${right} share no history`, "Pass a ref that the current branch was integrated with");
  }
  return result.stdout.trim();
}

export async function worktreeRoots(root: string): Promise<string[]> {
  const listed = await runGit(root, ["worktree", "list", "--porcelain", "-z"]);
  const roots: string[] = [];
  let current: string | null = null;
  for (const line of [...listed.stdout.split(NUL), ""]) {
    if (line.startsWith(WORKTREE_FIELD)) current = line.slice(WORKTREE_FIELD.length);
    else if (line === BARE_FIELD || line.startsWith(PRUNABLE_FIELD)) current = null;
    else if (line === "" && current !== null) {
      roots.push(current);
      current = null;
    }
  }
  return roots;
}

export async function treeHash(root: string, excludes: readonly string[]): Promise<string> {
  const directory = mkdtempSync(join(tmpdir(), TEMPORARY_INDEX_PREFIX));
  const index = join(directory, "index");
  try {
    const realIndex = await gitPath(root, "index");
    if (existsSync(realIndex)) copyFileSync(realIndex, index);
    const env = { GIT_INDEX_FILE: index };
    const added = await runGit(root, ["add", "--all", "--", "."], { allowedExitCodes: [SUCCESS, FATAL], env });
    if (added.exitCode !== SUCCESS) {
      throw new Exit(
        `git cannot hash the working tree: ${gitErrors(added.stderr)}`,
        "Commit, remove or ignore those paths (an embedded repository needs a commit), then run the command again",
      );
    }
    if (excludes.length > 0) {
      const pathspecs = excludes.map((glob) => `:(glob)${glob}`);
      await runGit(root, ["rm", "--cached", "-r", "-q", "--ignore-unmatch", "--", ...pathspecs], { env });
    }
    const written = await runGit(root, ["write-tree"], { env });
    return written.stdout.trim();
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

export async function withBaseWorktree<T>(
  root: string,
  base: string,
  use: (directory: string) => Promise<T>,
): Promise<T> {
  const worktree = await addBaseWorktree(root, base);
  try {
    return await use(worktree.directory);
  } finally {
    await removeBaseWorktree(root, worktree);
  }
}

export async function fileHashes(root: string, globs: readonly string[]): Promise<Record<string, string>> {
  if (globs.length === 0) return {};
  const listed = await runGit(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  const paths = uniqueSorted(splitNul(listed.stdout)).filter((path) => matchesAny(path, globs));
  return Object.fromEntries(
    paths.flatMap((path) => {
      const hash = sha256Path(join(root, path));
      return hash === null ? [] : [[path, hash]];
    }),
  );
}

async function addBaseWorktree(root: string, base: string): Promise<BaseWorktree> {
  const directory = mkdtempSync(join(tmpdir(), BASE_WORKTREE_PREFIX));
  const added = await runGit(root, [...WITHOUT_HOOKS, "worktree", "add", "--detach", directory, base], {
    allowedExitCodes: [SUCCESS, FATAL],
  });
  if (added.exitCode !== SUCCESS) {
    rmSync(directory, { force: true, recursive: true });
    throw new Error(`git worktree add ${directory} ${base} failed in ${root}: ${gitErrors(added.stderr)}`);
  }
  const admin = await runGit(directory, ["rev-parse", "--absolute-git-dir"], { allowedExitCodes: [SUCCESS, FATAL] });
  return { admin: admin.exitCode === SUCCESS ? admin.stdout.trim() : null, directory };
}

async function removeBaseWorktree(root: string, worktree: BaseWorktree): Promise<void> {
  const removed = await runGit(root, ["worktree", "remove", "--force", worktree.directory], {
    allowedExitCodes: [SUCCESS, FATAL],
  });
  rmSync(worktree.directory, { force: true, recursive: true });
  if (removed.exitCode !== SUCCESS && worktree.admin !== null) rmSync(worktree.admin, { force: true, recursive: true });
}

function gitErrors(stderr: string): string {
  const lines = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const errors = lines.filter((line) => ERROR_PREFIX.test(line)).map((line) => line.replace(ERROR_PREFIX, ""));
  return (errors.length > 0 ? errors : lines).join("; ") || "no output";
}

function sha256Path(path: string): string | null {
  const stats = lstatSync(path, { throwIfNoEntry: false });
  if (stats === undefined) return null;
  if (stats.isSymbolicLink()) return sha256Hex(readlinkSync(path));
  return stats.isFile() ? sha256Hex(readFileSync(path)) : null;
}

function spawnGit(argv: string[], cwd: string, env: Record<string, string> | undefined) {
  try {
    return Bun.spawn(argv, {
      cwd,
      env: env ? { ...process.env, ...env } : process.env,
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
    });
  } catch (cause) {
    throw new Error(`Could not run ${argv.join(" ")} in ${cwd}`, { cause });
  }
}

function splitNul(output: string): string[] {
  return output.split(NUL).filter((path) => path.length > 0);
}

function uniqueSorted(paths: readonly string[]): string[] {
  return [...new Set(paths)].sort(compareStrings);
}
