import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { STATE_DIRECTORY } from "./store";

export type GitLocations = { state: string; mainCheckout: string; common: string };
export type PointerReader = (path: string) => string | null;

export const GIT_POINTER_MAX_BYTES = 4096;

const GIT_ENTRY = ".git";
const GIT_FILE_PREFIX = "gitdir:";
const COMMON_DIRECTORY_FILE = "commondir";
const BACK_LINK_FILE = "gitdir";
const WORKTREES_DIRECTORY = "worktrees";

export function gitLocations(root: string, read: PointerReader = readPointer): GitLocations {
  const entry = join(root, GIT_ENTRY);
  if (statSync(entry).isDirectory()) return { common: entry, mainCheckout: root, state: join(entry, STATE_DIRECTORY) };
  const gitDirectory = pointedDirectory(root, read);
  const common = read(join(gitDirectory, COMMON_DIRECTORY_FILE));
  const commonDirectory = common === null ? gitDirectory : resolve(gitDirectory, common.trim());
  const mainCheckout = basename(commonDirectory) === GIT_ENTRY ? dirname(commonDirectory) : root;
  return { common: commonDirectory, mainCheckout, state: join(gitDirectory, STATE_DIRECTORY) };
}

export function repositoryDirectory(root: string): string | null {
  try {
    return verifiedCommonDirectory(root);
  } catch {
    return null;
  }
}

export function mainCheckoutOf(repository: string): string | null {
  return basename(repository) === GIT_ENTRY ? dirname(repository) : null;
}

export function worktreeRoots(repository: string): string[] {
  const main = mainCheckoutOf(repository);
  return [...(main === null ? [] : [main]), ...linkedWorktreeRoots(repository)];
}

export function readPointer(path: string): string | null {
  if (!existsSync(path)) return null;
  const stats = statSync(path);
  if (!stats.isFile()) throw new Error(`${path} is not a regular file`);
  if (stats.size > GIT_POINTER_MAX_BYTES) throw new Error(`${path} is larger than ${GIT_POINTER_MAX_BYTES} bytes`);
  return readFileSync(path, "utf8");
}

function verifiedCommonDirectory(root: string): string | null {
  const entry = join(root, GIT_ENTRY);
  if (statSync(entry).isDirectory()) return realpathSync(entry);
  const gitDirectory = pointedDirectory(root, readPointer);
  const common = readPointer(join(gitDirectory, COMMON_DIRECTORY_FILE));
  if (common !== null) {
    return linksBack(gitDirectory, entry) ? realpathSync(resolve(gitDirectory, common.trim())) : null;
  }
  const foreign = basename(gitDirectory) === GIT_ENTRY && realpathSync(dirname(gitDirectory)) !== realpathSync(root);
  return foreign ? null : realpathSync(gitDirectory);
}

function linksBack(gitDirectory: string, entry: string): boolean {
  const backLink = readPointer(join(gitDirectory, BACK_LINK_FILE));
  if (backLink === null) return false;
  return realpathSync(resolve(gitDirectory, backLink.trim())) === realpathSync(entry);
}

function pointedDirectory(root: string, read: PointerReader): string {
  const entry = join(root, GIT_ENTRY);
  const pointer = (read(entry) ?? "").trim();
  if (!pointer.startsWith(GIT_FILE_PREFIX)) throw new Error(`${entry} does not name a git directory`);
  return resolve(root, pointer.slice(GIT_FILE_PREFIX.length).trim());
}

function linkedWorktreeRoots(repository: string): string[] {
  const directory = join(repository, WORKTREES_DIRECTORY);
  if (!existsSync(directory)) return [];
  return readdirSync(directory).flatMap((name) => {
    try {
      const backLink = readPointer(join(directory, name, BACK_LINK_FILE));
      return backLink === null ? [] : [dirname(resolve(directory, name, backLink.trim()))];
    } catch {
      return [];
    }
  });
}
