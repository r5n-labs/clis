import { copyFileSync, existsSync, mkdtempSync, readFileSync, readlinkSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { matchesAny } from "../domain/glob";
import { sha256Hex } from "../domain/hash";
import { absolutePathEnvironment } from "./absolute-path";
import type { GitEnvironment } from "./git-environment";
import { onInterrupt } from "./interrupts";
import { entryAt, throughLink } from "./paths";
import { indexDirectoryPrefix } from "./temporary";

export type GitOutput = { exitCode: number; stdout: string; stderr: string };

export type GitOptions = { env?: GitEnvironment; allowedExitCodes?: readonly number[]; stdin?: string };
export type GitConfigEntry = { scope: string; value: string };
export type GitRunner = (cwd: string, args: readonly string[], options?: GitOptions) => Promise<GitOutput>;

const NUL = "\0";
const LINE_BREAK = "\n";
const NEWLINE_BYTE = 0x0a;
const MISSING_OBJECT = "missing";
const FIELD_SEPARATOR = " ";
export const SUCCESS = 0;
const NOT_A_REPOSITORY = 128;
export const FATAL = 128;
const VERIFY_MISSING = 1;
export const CONFIG_UNSET = 1;
const NO_MERGE_BASE = 1;
const NOT_IGNORED = 1;
const CURRENT_DIRECTORY = ".";
const GIT_DIRECTORY_NAME = ".git";
export const MOVED_SUBMODULES = "--ignore-submodules=untracked";
const DIFF_NAMES = ["diff", "--name-only", "--no-renames", MOVED_SUBMODULES, "-z"];
const GIT = [
  "git",
  "--no-optional-locks",
  "--no-replace-objects",
  ...["core.fsmonitor=false", "core.untrackedCache=false", "core.trustctime=true", "core.checkStat=default"].flatMap(
    (setting) => ["-c", setting],
  ),
];
const WITHOUT_HOOKS = ["-c", "core.hooksPath=/dev/null"];
const OLDEST_INDEX_SECONDS = 1;
const HIDDEN_TAG = /^(?:[a-z]|S) /;
const SKIPPED_TAG = /^s/i;
const TAG_LENGTH = 2;
const SYMLINK_HASH_PREFIX = "symlink:";
const SYMLINK_BLOB_PREFIX = "symlink ";
const SYMLINK_MODE = "120000";
const GITLINK_MODE = "160000";
const TREE_ENTRY = /^(\d{6}) (\w+) ([0-9a-f]+)\t([\s\S]*)$/;
const REMOTES_NAMESPACE = "refs/remotes";
const BOUNDARY_MARK = "-";
const HEAD_REVISION = "HEAD";
const REVEAL_FLAGS = ["--no-assume-unchanged", "--no-skip-worktree"];
const WORKTREE_FIELD = "worktree ";
const BARE_FIELD = "bare";
const PRUNABLE_FIELD = "prunable";
const ERROR_PREFIX = /^(?:error|fatal): /;
const TRAILING_LINE_BREAK = /\r?\n$/;
const SCOPE_SEPARATOR = "\t";
const NOT_FOUND = -1;
const STOP_SIGNAL = "SIGKILL";
const runningGit = new Set<Bun.Subprocess>();
let gitStopped = false;

export async function runGit(cwd: string, args: readonly string[], options: GitOptions = {}): Promise<GitOutput> {
  const argv = [...GIT, ...args];
  const child = spawnGit(argv, cwd, options);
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

export function stopGitProcesses(): void {
  gitStopped = true;
  for (const child of runningGit) child.kill(STOP_SIGNAL);
  runningGit.clear();
}

export function runGitWithoutHooks(cwd: string, args: readonly string[], options?: GitOptions): Promise<GitOutput> {
  return runGit(cwd, [...WITHOUT_HOOKS, ...args], options);
}

export async function repositoryRoot(cwd: string): Promise<string> {
  const result = await runGit(cwd, ["rev-parse", "--show-toplevel"], { allowedExitCodes: [SUCCESS, NOT_A_REPOSITORY] });
  if (result.exitCode !== SUCCESS) {
    throw new Exit(`${cwd} is not inside a git working tree`, "Run ari from inside a git repository");
  }
  return result.stdout.trim();
}

export async function gitPath(root: string, relative: string, run: GitRunner = runGit): Promise<string> {
  const result = await run(root, ["rev-parse", "--git-path", relative]);
  return resolve(root, result.stdout.trim());
}

export async function commonGitPath(root: string, relative: string): Promise<string> {
  const result = await runGit(root, ["rev-parse", "--git-common-dir"]);
  return resolve(root, result.stdout.trim(), relative);
}

export async function commonDirectory(root: string): Promise<string> {
  return commonGitPath(root, CURRENT_DIRECTORY);
}

export function mainCheckoutOf(common: string, root: string): string {
  return basename(common) === GIT_DIRECTORY_NAME ? dirname(common) : root;
}

export async function isIgnored(worktree: string, path: string): Promise<boolean> {
  const result = await runGit(worktree, ["check-ignore", "--quiet", "--", path], {
    allowedExitCodes: [SUCCESS, NOT_IGNORED],
  });
  return result.exitCode === SUCCESS;
}

export async function ignoredByRules(root: string, path: string): Promise<boolean> {
  const result = await runGit(root, ["check-ignore", "--quiet", "--no-index", "--", path], {
    allowedExitCodes: [SUCCESS, NOT_IGNORED],
  });
  return result.exitCode === SUCCESS;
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

export async function gitConfigEntry(root: string, key: string): Promise<GitConfigEntry | null> {
  const args = ["config", "--show-scope", "--get", key];
  const result = await runGit(root, args, { allowedExitCodes: [SUCCESS, CONFIG_UNSET] });
  const line = result.stdout.replace(TRAILING_LINE_BREAK, "");
  const separator = line.indexOf(SCOPE_SEPARATOR);
  if (result.exitCode !== SUCCESS || separator === NOT_FOUND) return null;
  return { scope: line.slice(0, separator), value: line.slice(separator + 1) };
}

export async function changedFilesSince(root: string, base: string): Promise<string[]> {
  const unstaged = await withTemporaryIndex(root, runGitWithoutHooks, async (env) => {
    await revealPaths(root, await hiddenFiles(root), env, runGitWithoutHooks);
    return runGit(root, [...DIFF_NAMES, base, "--"], { env });
  });
  const staged = await runGit(root, [...DIFF_NAMES, "--cached", base, "--"]);
  const untracked = await runGit(root, ["ls-files", "--others", "--exclude-standard", "-z"]);
  return uniqueSorted([unstaged, staged, untracked].flatMap((result) => splitNul(result.stdout)));
}

export async function changedFilesBetween(root: string, base: string, commit: string): Promise<string[]> {
  const diff = await runGit(root, [...DIFF_NAMES, base, commit, "--"]);
  return uniqueSorted(splitNul(diff.stdout));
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

export async function treeHash(
  root: string,
  excludes: readonly string[],
  run: GitRunner = runGitWithoutHooks,
): Promise<string> {
  return withTemporaryIndex(root, run, async (env) => {
    await revealPaths(root, await hiddenFiles(root, run), env, run);
    const added = await run(root, ["add", "--all", "--sparse", "--", "."], { allowedExitCodes: [SUCCESS, FATAL], env });
    if (added.exitCode !== SUCCESS) {
      throw new Exit(
        `git cannot hash the working tree: ${gitErrors(added.stderr)}`,
        "Commit, remove or ignore those paths (an embedded repository needs a commit), then run the command again",
      );
    }
    if (excludes.length > 0) {
      const pathspecs = excludes.map((glob) => `:(glob)${glob}`);
      await run(root, ["rm", "--cached", "-r", "-q", "--sparse", "--ignore-unmatch", "--", ...pathspecs], { env });
    }
    const written = await run(root, ["write-tree"], { env });
    return written.stdout.trim();
  });
}

export async function treeBlobs(
  root: string,
  commit: string,
  globs: readonly string[],
): Promise<Record<string, string>> {
  if (globs.length === 0) return {};
  return matchingBlobs(await treeEntries(root, commit), globs);
}

export async function treeEntries(root: string, commit: string): Promise<Record<string, string>> {
  const listed = await runGit(root, ["ls-tree", "-r", "-z", "--full-tree", commit]);
  const blobs: Record<string, string> = {};
  for (const line of splitNul(listed.stdout)) {
    const [mode, , object, path] = TREE_ENTRY.exec(line)?.slice(1) ?? [];
    if (mode === undefined || object === undefined || path === undefined || mode === GITLINK_MODE) continue;
    blobs[path] = mode === SYMLINK_MODE ? `${SYMLINK_BLOB_PREFIX}${object}` : object;
  }
  return blobs;
}

export function matchingBlobs(entries: Record<string, string>, globs: readonly string[]): Record<string, string> {
  return Object.fromEntries(Object.entries(entries).filter(([path]) => matchesAny(path, globs)));
}

export async function unpushedBoundary(root: string, head = HEAD_REVISION): Promise<string[] | null> {
  const remotes = await runGit(root, ["for-each-ref", "--count=1", "--format=%(refname)", REMOTES_NAMESPACE]);
  if (remotes.stdout.trim().length === 0) return null;
  const listed = await runGit(root, ["rev-list", "--boundary", head, "--not", "--remotes"]);
  const lines = listed.stdout.split(LINE_BREAK).filter((line) => line.length > 0);
  if (lines.every((line) => line.startsWith(BOUNDARY_MARK))) return null;
  const boundary = lines
    .filter((line) => line.startsWith(BOUNDARY_MARK))
    .map((line) => line.slice(BOUNDARY_MARK.length));
  return [...new Set(boundary)];
}

export async function fileHashes(root: string, globs: readonly string[]): Promise<Record<string, string>> {
  if (globs.length === 0) return {};
  const listed = await runGit(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  const links = new Map<string, boolean>();
  const paths = uniqueSorted(splitNul(listed.stdout)).filter(
    (path) => matchesAny(path, globs) && !throughLink(root, path, links),
  );
  return Object.fromEntries(
    paths.flatMap((path) => {
      const hash = sha256Path(join(root, path));
      return hash === null ? [] : [[path, hash]];
    }),
  );
}

export function gitErrors(stderr: string): string {
  const lines = stderr
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  const errors = lines.filter((line) => ERROR_PREFIX.test(line)).map((line) => line.replace(ERROR_PREFIX, ""));
  return (errors.length > 0 ? errors : lines).join("; ") || "no output";
}

export async function hiddenFiles(root: string, run: GitRunner = runGit): Promise<string[]> {
  const listed = await run(root, ["ls-files", "-v", "-z"]);
  const hidden = splitNul(listed.stdout).filter((line) => HIDDEN_TAG.test(line));
  const sparse = hidden.some((line) => SKIPPED_TAG.test(line)) && (await sparseCheckout(root, run));
  return hidden
    .filter((line) => !(sparse && SKIPPED_TAG.test(line)) || entryAt(join(root, pathOf(line))) !== null)
    .map(pathOf);
}

async function sparseCheckout(root: string, run: GitRunner): Promise<boolean> {
  const result = await run(root, ["config", "--type=bool", "core.sparseCheckout"], {
    allowedExitCodes: [SUCCESS, CONFIG_UNSET],
  });
  return result.stdout.trim() === "true";
}

function pathOf(line: string): string {
  return line.slice(TAG_LENGTH);
}

async function revealPaths(root: string, paths: readonly string[], env: GitEnvironment, run: GitRunner): Promise<void> {
  if (paths.length === 0) return;
  const stdin = `${paths.join(NUL)}${NUL}`;
  for (const flag of REVEAL_FLAGS) await run(root, ["update-index", flag, "-z", "--stdin"], { env, stdin });
}

async function withTemporaryIndex<T>(
  root: string,
  run: GitRunner,
  use: (env: GitEnvironment) => Promise<T>,
): Promise<T> {
  const directory = mkdtempSync(join(tmpdir(), indexDirectoryPrefix(root)));
  const index = join(directory, "index");
  const remove = (): void => rmSync(directory, { force: true, recursive: true });
  const release = onInterrupt(remove);
  try {
    const realIndex = await gitPath(root, "index", run);
    if (existsSync(realIndex)) {
      copyFileSync(realIndex, index);
      utimesSync(index, OLDEST_INDEX_SECONDS, OLDEST_INDEX_SECONDS);
    }
    return await use({ GIT_INDEX_FILE: index });
  } finally {
    remove();
    release();
  }
}

function sha256Path(path: string): string | null {
  const stats = entryAt(path);
  if (stats?.isSymbolicLink()) return `${SYMLINK_HASH_PREFIX}${sha256Hex(readlinkSync(path))}`;
  return stats?.isFile() ? sha256Hex(readFileSync(path)) : null;
}

function spawnGit(argv: string[], cwd: string, options: GitOptions) {
  if (gitStopped) throw new Error(`Did not run ${argv.join(" ")} in ${cwd}: ari stopped its git processes`);
  try {
    const child = Bun.spawn(argv, {
      cwd,
      env: { ...process.env, ...absolutePathEnvironment(), ...options.env },
      stderr: "pipe",
      stdin: options.stdin === undefined ? "ignore" : new TextEncoder().encode(options.stdin),
      stdout: "pipe",
    });
    runningGit.add(child);
    void child.exited.finally(() => runningGit.delete(child));
    return child;
  } catch (cause) {
    throw new Error(`Could not run ${argv.join(" ")} in ${cwd}`, { cause });
  }
}

export async function checkoutHash(cwd: string, path: string, blob: string): Promise<string> {
  if (!blob.startsWith(SYMLINK_BLOB_PREFIX)) {
    return sha256Hex(await gitBytes(cwd, ["cat-file", "--filters", `--path=${path}`, blob]));
  }
  const target = await gitBytes(cwd, ["cat-file", "blob", blob.slice(SYMLINK_BLOB_PREFIX.length)]);
  return `${SYMLINK_HASH_PREFIX}${sha256Hex(target)}`;
}

async function gitBytes(cwd: string, args: readonly string[]): Promise<Uint8Array> {
  const child = spawnGit([...GIT, ...args], cwd, {});
  const [bytes, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).bytes(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode === SUCCESS) return bytes;
  throw new Error(`git ${args.join(" ")} failed in ${cwd} with exit code ${exitCode}: ${stderr.trim() || "no output"}`);
}

export async function readBlobs(cwd: string, objects: readonly string[]): Promise<string[]> {
  if (objects.length === 0) return [];
  const argv = [...GIT, "cat-file", "--batch"];
  const child = spawnGit(argv, cwd, { stdin: `${objects.join(LINE_BREAK)}${LINE_BREAK}` });
  const [bytes, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).bytes(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== SUCCESS) {
    throw new Error(
      `git cat-file --batch failed in ${cwd} with exit code ${exitCode}: ${stderr.trim() || "no output"}`,
    );
  }
  const decoder = new TextDecoder();
  const texts: string[] = [];
  let offset = 0;
  for (const object of objects) {
    const end = bytes.indexOf(NEWLINE_BYTE, offset);
    const [, type, size] = decoder.decode(bytes.subarray(offset, end < 0 ? bytes.length : end)).split(FIELD_SEPARATOR);
    if (end < 0 || type === MISSING_OBJECT || size === undefined) {
      throw new Error(`git cat-file --batch could not read ${object} in ${cwd}`);
    }
    const start = end + 1;
    const length = Number(size);
    texts.push(decoder.decode(bytes.subarray(start, start + length)));
    offset = start + length + 1;
  }
  return texts;
}

export function splitNul(output: string): string[] {
  return output.split(NUL).filter((path) => path.length > 0);
}

function uniqueSorted(paths: readonly string[]): string[] {
  return [...new Set(paths)].sort(compareStrings);
}
