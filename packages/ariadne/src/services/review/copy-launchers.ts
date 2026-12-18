import { isDeepStrictEqual } from "node:util";
import { matchesAny } from "../../domain/glob";
import { isJsonObject, type JsonObject } from "../hooks/settings-file";
import type { GitRunner } from "../repo";

export type ChangeSide = { mode: string; oid: string };
export type FoldedChange = { folded: string; base: ChangeSide; snapshot: ChangeSide };

const LAUNCHER_NAMES: ReadonlySet<string> = new Set([
  ".corepack.env",
  ".mise.toml",
  ".miserc.local.toml",
  ".miserc.toml",
  ".node-version",
  ".npmrc",
  ".nvmrc",
  ".pnpmfile.cjs",
  ".pnpmfile.mjs",
  ".python-version",
  ".ruby-version",
  ".tool-versions",
  ".yarnrc",
  ".yarnrc.yml",
  "bunfig.toml",
  "mise.toml",
  "pnpm-workspace.yaml",
  "rust-toolchain",
  "rust-toolchain.toml",
]);
const MISE_VARIANT = /^\.?mise\..+\.toml$/;
const RTX_FILE = /^\.rtx(\..+)?\.toml$/;
const LAUNCHER_FILE_GLOBS = [
  "**/.config/miserc.toml",
  "**/.config/mise/config.toml",
  "**/.config/mise/config.*.toml",
  "**/.config/mise/conf.d/*.toml",
  "**/.mise/config.toml",
  "**/.mise/config.*.toml",
  "**/.mise/conf.d/*.toml",
  "**/mise/config.toml",
  "**/mise/config.*.toml",
  "**/mise/conf.d/*.toml",
  "**/.yarn/releases/**",
  "**/.yarn/plugins/**",
];
const LAUNCHER_DIRECTORY_GLOBS = [
  "**/.config",
  "**/.config/mise",
  "**/.config/mise/conf.d",
  "**/.mise",
  "**/.mise/conf.d",
  "**/mise",
  "**/mise/conf.d",
  "**/.yarn",
  "**/.yarn/releases",
  "**/.yarn/plugins",
];
const MANIFEST_NAME = "package.json";
const MANIFEST_FIELDS = ["packageManager", "devEngines", "volta"];
const ABSENT_MODE = "000000";
const REGULAR_MODE_PREFIX = "100";
const ABSENT_MANIFEST: JsonObject = {};

export function isLauncher(path: string, link: boolean, manifests: ReadonlySet<string>): boolean {
  const name = lastSegment(path);
  if (LAUNCHER_NAMES.has(name) || MISE_VARIANT.test(name) || RTX_FILE.test(name)) return true;
  if (matchesAny(path, LAUNCHER_FILE_GLOBS)) return true;
  if (name === MANIFEST_NAME) return link || manifests.has(path);
  return link && matchesAny(path, LAUNCHER_DIRECTORY_GLOBS);
}

export async function changedManifests(
  git: GitRunner,
  directory: string,
  changes: readonly FoldedChange[],
): Promise<ReadonlySet<string>> {
  const manifests = new Set<string>();
  for (const change of changes) {
    if (lastSegment(change.folded) !== MANIFEST_NAME) continue;
    if (await manifestLaunches(git, directory, change)) manifests.add(change.folded);
  }
  return manifests;
}

async function manifestLaunches(git: GitRunner, directory: string, change: FoldedChange): Promise<boolean> {
  const base = await manifestAt(git, directory, change.base);
  const snapshot = await manifestAt(git, directory, change.snapshot);
  return base === null || snapshot === null || MANIFEST_FIELDS.some((field) => differs(base, snapshot, field));
}

export function isPresent(side: Pick<ChangeSide, "mode">): boolean {
  return side.mode !== ABSENT_MODE;
}

export function isRegularFile(side: Pick<ChangeSide, "mode">): boolean {
  return side.mode.startsWith(REGULAR_MODE_PREFIX);
}

async function manifestAt(git: GitRunner, directory: string, side: ChangeSide): Promise<JsonObject | null> {
  if (!isPresent(side)) return ABSENT_MANIFEST;
  if (!isRegularFile(side)) return null;
  const blob = await git(directory, ["cat-file", "blob", side.oid]);
  try {
    const parsed: unknown = JSON.parse(blob.stdout);
    return isJsonObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function differs(base: JsonObject, snapshot: JsonObject, field: string): boolean {
  return !isDeepStrictEqual(base[field], snapshot[field]);
}

function lastSegment(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}
