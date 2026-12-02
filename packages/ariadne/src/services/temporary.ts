import { realpathSync } from "node:fs";
import { sha256Hex } from "../domain/hash";

export const BASE_WORKTREE_PREFIX = "ari-base-";
export const INDEX_DIRECTORY_PREFIX = "ari-index-";

const TAG_LENGTH = 12;

export function indexDirectoryPrefix(root: string): string {
  return `${INDEX_DIRECTORY_PREFIX}${repositoryTag(root)}-`;
}

export function repositoryTag(root: string): string {
  return sha256Hex(canonical(root)).slice(0, TAG_LENGTH);
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
