import { MOVED_SUBMODULES, runGit, splitNul } from "../repo";
import type { RangedWindow } from "./context";

export type CommitPath = { commit: string; path: string };
export type ParentedPath = CommitPath & { parents: string[] };
export type MergeShape = "skip" | "combined";
export type Merge = { commit: string; parents: string[] };
export type RemergeSupport = { supported: boolean; version: string };

type Header = { commit: string; parents: string[] };

const NUL = "\0";
const LINE_BREAK = "\n";
const SPACE = " ";
const ENTRY_MARK = ":";
const COMMIT_PATTERN = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const MERGE_ARGS: Record<MergeShape, string> = { combined: "-c", skip: "--no-merges" };
const RAW_ARGS = ["--no-renames", "--no-show-signature", "-z", "--format=%H %P", "--raw"];
const LOG_ARGS = ["--root", MOVED_SUBMODULES, ...RAW_ARGS];
const DELETION_ARGS = ["log", "-m", "--full-history", "--reverse", "--diff-filter=D", ...RAW_ARGS];
const REMERGE_ARGS = [
  "show",
  "--remerge-diff",
  "--no-renames",
  MOVED_SUBMODULES,
  "--no-show-signature",
  "--format=",
  "--name-only",
  "-z",
];
const REMERGE_MAJOR = 2;
const REMERGE_MINOR = 36;
const VERSION_PATTERN = /(\d+)\.(\d+)/;
const VERSION_PREFIX = "git version ";

export const REMERGE_GIT = `${REMERGE_MAJOR}.${REMERGE_MINOR}`;
export const MERGE_PARENTS = 2;

export function rangeRevisions(window: RangedWindow): string[] {
  return window.mode === "local" ? [window.head, "--not", "--remotes"] : [`${window.fork}..${window.head}`];
}

export async function mergesOf(root: string, revisions: readonly string[]): Promise<Merge[]> {
  const listed = await runGit(root, ["rev-list", "--merges", "--parents", ...revisions, "--"]);
  return listed.stdout
    .split(LINE_BREAK)
    .filter((line) => line.length > 0)
    .map((line) => {
      const [commit = "", ...parents] = line.split(SPACE);
      return { commit, parents };
    });
}

export async function remergeSupport(root: string): Promise<RemergeSupport> {
  const shown = (await runGit(root, ["version"])).stdout.trim();
  const version = shown.startsWith(VERSION_PREFIX) ? shown.slice(VERSION_PREFIX.length) : shown;
  const [, major, minor] = VERSION_PATTERN.exec(version) ?? [];
  const supported =
    major !== undefined &&
    minor !== undefined &&
    (Number(major) > REMERGE_MAJOR || (Number(major) === REMERGE_MAJOR && Number(minor) >= REMERGE_MINOR));
  return { supported, version };
}

export async function remergePaths(root: string, merge: string): Promise<string[]> {
  return splitNul((await runGit(root, [...REMERGE_ARGS, merge, "--"])).stdout);
}

export async function commitPaths(
  root: string,
  revisions: readonly string[],
  merges: MergeShape,
): Promise<CommitPath[]> {
  const args = ["log", MERGE_ARGS[merges], ...LOG_ARGS];
  const { stdout } = await runGit(root, [...args, ...revisions, "--"]);
  return parsedLog(stdout.split(NUL), `git ${[...args, ...revisions].join(" ")}`).map(({ commit, path }) => ({
    commit,
    path,
  }));
}

export async function deletedPaths(root: string, range: string, pathspec: string): Promise<ParentedPath[]> {
  const { stdout } = await runGit(root, [...DELETION_ARGS, range, "--", pathspec]);
  return parsedLog(stdout.split(NUL), `git ${[...DELETION_ARGS, range, "--", pathspec].join(" ")}`);
}

function parsedLog(tokens: readonly string[], command: string): ParentedPath[] {
  const paths: ParentedPath[] = [];
  let header: Header | null = null;
  let index = 0;
  while (index < tokens.length) {
    const token = withoutLineBreak(tokens[index] ?? "");
    index += 1;
    if (token.length === 0) continue;
    if (token.startsWith(ENTRY_MARK)) {
      const path = tokens[index];
      index += 1;
      if (header === null || path === undefined) throw unreadable(command, token);
      paths.push({ commit: header.commit, parents: header.parents, path });
      continue;
    }
    header = headerOf(token, command);
  }
  return paths;
}

function headerOf(token: string, command: string): Header {
  const [commit, ...parents] = token.split(SPACE).filter((part) => part.length > 0);
  if (commit === undefined || ![commit, ...parents].every((id) => COMMIT_PATTERN.test(id))) {
    throw unreadable(command, token);
  }
  return { commit, parents };
}

function withoutLineBreak(token: string): string {
  return token.startsWith(LINE_BREAK) ? token.slice(LINE_BREAK.length) : token;
}

function unreadable(command: string, token: string): Error {
  return new Error(`${command} printed ${JSON.stringify(token)} where a commit or a raw diff entry belongs`);
}
