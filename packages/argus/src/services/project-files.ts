import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { FileMode } from "../domain/source-target";

const OWNER_EXECUTABLE = 0o100;
const PERMISSION_ERRORS = new Set(["EACCES", "EPERM"]);
const FAILURE_EXIT_CODE = 1;
const KIBIBYTE = 1024;
const BINARY_SNIFF_BYTES = 8 * KIBIBYTE;
const HASH_CHUNK_BYTES = 1024 * KIBIBYTE;
const NUL_BYTE = 0;
export const UNREADABLE_FILE_TAG = "UnreadableFile";

const globs = new Map<string, Bun.Glob>();
const exclusions = new WeakMap<readonly string[], Map<string, boolean>>();
const realRoots = new Map<string, string>();

function isPermissionError(error: unknown): boolean {
  return error instanceof Error && "code" in error && PERMISSION_ERRORS.has(String(error.code));
}

function readDirectory(root: string, directory: string) {
  try {
    return readdirSync(join(root, directory), { withFileTypes: true });
  } catch (error) {
    if (!isPermissionError(error)) throw error;
    const path = directory || ".";
    throw new Exit(
      `Cannot read project directory: ${path}`,
      `Fix its permissions or add "${path}" to exclude`,
      FAILURE_EXIT_CODE,
      { tag: "UnreadableDirectory", cause: error },
    );
  }
}

function glob(pattern: string): Bun.Glob {
  const known = globs.get(pattern) ?? new Bun.Glob(pattern);
  globs.set(pattern, known);
  return known;
}

export function matches(path: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => glob(pattern).match(path));
}

export function isExcluded(path: string, patterns: readonly string[]): boolean {
  const known = exclusions.get(patterns) ?? new Map<string, boolean>();
  exclusions.set(patterns, known);
  let ancestor = "";
  for (const part of path.replace(/\/$/, "").split("/")) {
    ancestor = ancestor ? `${ancestor}/${part}` : part;
    const excluded = known.get(ancestor) ?? (matches(ancestor, patterns) || matches(`${ancestor}/`, patterns));
    known.set(ancestor, excluded);
    if (excluded) return true;
  }
  return false;
}

export function* projectPaths(root: string, exclude: readonly string[], directory = ""): Generator<string> {
  for (const entry of readDirectory(root, directory).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = directory ? `${directory}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink() || isExcluded(path, exclude)) continue;
    if (entry.isDirectory()) yield* projectPaths(root, exclude, path);
    else if (entry.isFile()) yield path;
  }
}

export function readProjectFile(root: string, path: string): { source: string; mode: FileMode } {
  return withProjectFile(root, path, (descriptor) => ({
    source: readFileSync(descriptor).toString("utf8"),
    mode: fstatSync(descriptor).mode & OWNER_EXECUTABLE ? "100755" : "100644",
  }));
}

export function hashProjectText(root: string, path: string): string | undefined {
  return withProjectFile(root, path, (descriptor) => {
    const head = Buffer.alloc(BINARY_SNIFF_BYTES);
    const length = fill(descriptor, head);
    if (head.subarray(0, length).includes(NUL_BYTE)) return undefined;
    const hash = createHash("sha256").update(head.subarray(0, length));
    if (length < head.length) return hash.digest("hex");
    const chunk = Buffer.alloc(HASH_CHUNK_BYTES);
    for (let read = readSync(descriptor, chunk); read > 0; read = readSync(descriptor, chunk))
      hash.update(chunk.subarray(0, read));
    return hash.digest("hex");
  });
}

function fill(descriptor: number, buffer: Buffer): number {
  let length = 0;
  while (length < buffer.length) {
    const read = readSync(descriptor, buffer, length, buffer.length - length, null);
    if (!read) break;
    length += read;
  }
  return length;
}

function withProjectFile<T>(root: string, path: string, read: (descriptor: number) => T): T {
  try {
    return readContents(root, path, read);
  } catch (error) {
    if (!isPermissionError(error)) throw error;
    throw new Exit(
      `Cannot read project file: ${path}`,
      `Fix its permissions or add "${path}" to exclude`,
      FAILURE_EXIT_CODE,
      { tag: UNREADABLE_FILE_TAG, cause: error },
    );
  }
}

function realRoot(root: string): string {
  const known = realRoots.get(root) ?? realpathSync(root);
  realRoots.set(root, known);
  return known;
}

function readContents<T>(root: string, path: string, read: (descriptor: number) => T): T {
  const absolute = resolve(root, path);
  const resolved = realpathSync(absolute);
  const rel = relative(realRoot(root), resolved);
  if (rel === ".." || rel.startsWith(`..${sep}`) || lstatSync(absolute).isSymbolicLink())
    throw new Exit(`Source escapes project or is a symlink: ${path}`);
  const descriptor = openSync(absolute, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    return read(descriptor);
  } finally {
    closeSync(descriptor);
  }
}
