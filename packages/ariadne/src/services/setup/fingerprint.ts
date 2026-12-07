import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, relative } from "node:path";
import { compareStrings } from "../../domain/compare";
import { sha256Hex } from "../../domain/hash";
import { entryAt } from "../paths";
import type { GitDirectories } from "./git-directories";
import { isWithin, realPathOrNull } from "./inside";

export type Fingerprint = {
  entries: ReadonlyMap<string, string>;
  skipped: ReadonlyMap<string, string>;
  unreadable: ReadonlySet<string>;
  outside: ReadonlyMap<string, string>;
  watches: readonly string[];
};

type Context = {
  entries: Map<string, string>;
  skipped: Map<string, string>;
  unreadable: Set<string>;
  outside: Map<string, string>;
};
type Scope = { bases: readonly string[]; budget: { paths: number; bytes: number }; chain: readonly string[] };
type Watch = { label: string; path: string | null; bases: readonly string[] };

const MAX_PATHS = 2000;
const MAX_HASHED_BYTES = 32 * 1024 * 1024;
const MAX_LINK_DEPTH = 5;
const MODE_MASK = 0o7777;
const OCTAL_RADIX = 8;
const GIT_HOOKS = ".git/hooks";
const GIT_CONFIG = ".git/config";
const GIT_INFO = ".git/info";
export const WATCHED_PATHS = [
  ".claude/settings.json",
  ".claude/settings.local.json",
  ".mcp.json",
  ".claude/skills",
  ".agents/skills",
  ".claude/commands",
  ".claude/agents",
  ".claude/rules",
  ".claude/CLAUDE.md",
  "AGENTS.md",
  "CLAUDE.md",
  "CLAUDE.local.md",
  ".ari",
];
export const GIT_WATCHED_PATHS = [GIT_HOOKS, GIT_CONFIG, GIT_INFO];
export const DIRECTORY_ENTRY = "dir";
const UNREADABLE = "unreadable";
const OTHER = "other";
const LINK_PREFIX = "link:";
const FILE_PREFIX = "file:";
const DANGLING_LINK = "->absent";
const LINKED_DIRECTORY = "->dir";
const LINKED_ENTRY = "->";

export function takeFingerprint(root: string, git: GitDirectories): Fingerprint {
  const realRoot = realPathOrNull(root) ?? root;
  const realCommon = realPathOrNull(git.commonDirectory) ?? git.commonDirectory;
  const repository = [realRoot, realCommon];
  const context: Context = { entries: new Map(), outside: new Map(), skipped: new Map(), unreadable: new Set() };
  const watches = watchesOf(root, realRoot, repository, git);
  for (const watch of watches) walkWatch(context, realRoot, watch);
  return {
    entries: context.entries,
    outside: context.outside,
    skipped: context.skipped,
    unreadable: context.unreadable,
    watches: watches.map(({ label }) => label),
  };
}

export function hooksLabel(root: string, hooksDirectory: string): string {
  return isWithin(root, hooksDirectory) ? relative(root, hooksDirectory) : hooksDirectory;
}

function watchesOf(root: string, realRoot: string, repository: readonly string[], git: GitDirectories): Watch[] {
  const standard = join(git.commonDirectory, "hooks");
  const custom: Watch[] =
    git.hooksDirectory === standard
      ? []
      : [
          {
            bases: [...repository, realPathOrNull(git.hooksDirectory) ?? git.hooksDirectory],
            label: hooksLabel(root, git.hooksDirectory),
            path: git.hooksDirectory,
          },
        ];
  return [
    { bases: repository, label: GIT_HOOKS, path: standard },
    ...custom,
    { bases: repository, label: GIT_CONFIG, path: join(git.commonDirectory, "config") },
    { bases: repository, label: GIT_INFO, path: join(git.commonDirectory, "info") },
    ...WATCHED_PATHS.map((label) => ({ bases: [realRoot], label, path: null })),
  ];
}

function walkWatch(context: Context, realRoot: string, { bases, label, path }: Watch): void {
  try {
    const start = path ?? enterWatch(context, realRoot, label);
    if (start === null) return;
    const budget = { bytes: MAX_HASHED_BYTES, paths: MAX_PATHS };
    visit(context, { bases, budget, chain: seedChain(start) }, label, start);
  } catch {
    context.entries.set(label, UNREADABLE);
    context.unreadable.add(label);
  }
}

function seedChain(start: string): string[] {
  const real = realPathOrNull(start);
  return real === null || entryAt(start)?.isSymbolicLink() === true ? [] : [real];
}

function enterWatch(context: Context, realRoot: string, label: string): string | null {
  const parts = label.split("/");
  let current = realRoot;
  for (const [index, part] of parts.slice(0, -1).entries()) {
    const prefix = parts.slice(0, index + 1).join("/");
    const next = join(current, part);
    const stats = entryAt(next);
    if (stats === null || !(stats.isDirectory() || stats.isSymbolicLink())) return null;
    if (!stats.isSymbolicLink()) {
      current = next;
      continue;
    }
    const target = readlinkSync(next);
    context.entries.set(prefix, `${LINK_PREFIX}${target}`);
    const real = realPathOrNull(next);
    if (real === null) return null;
    if (!isWithin(realRoot, real)) {
      context.outside.set(prefix, target);
      context.skipped.set(label, prefix);
      return null;
    }
    current = real;
  }
  return join(current, parts.at(-1) ?? label);
}

function visit(context: Context, scope: Scope, label: string, path: string): void {
  try {
    const stats = entryAt(path);
    if (stats === null) return;
    const exhausted = scope.budget.paths <= 0 || (stats.isFile() && stats.size > scope.budget.bytes);
    if (exhausted) {
      context.skipped.set(label, enclosing(label));
      return;
    }
    scope.budget.paths -= 1;
    if (stats.isSymbolicLink()) followLink(context, scope, label, path);
    else if (stats.isDirectory()) walkDirectory(context, scope, label, path);
    else context.entries.set(label, stats.isFile() ? fileEntry(path, stats.size, stats.mode, scope) : OTHER);
  } catch {
    context.entries.set(label, UNREADABLE);
    context.unreadable.add(label);
  }
}

function walkDirectory(context: Context, scope: Scope, label: string, path: string): void {
  context.entries.set(label, DIRECTORY_ENTRY);
  for (const child of readdirSync(path).sort(compareStrings))
    visit(context, scope, `${label}/${child}`, join(path, child));
}

function followLink(context: Context, scope: Scope, label: string, path: string): void {
  const target = readlinkSync(path);
  const real = realPathOrNull(path);
  const written = `${LINK_PREFIX}${target}`;
  if (real === null) {
    context.entries.set(label, `${written}${DANGLING_LINK}`);
    return;
  }
  if (!scope.bases.some((base) => isWithin(base, real))) {
    context.entries.set(label, written);
    context.outside.set(label, target);
    context.skipped.set(label, label);
    return;
  }
  const stats = entryAt(real);
  if (stats === null) return;
  if (stats.isFile()) {
    context.entries.set(label, `${written}${LINKED_ENTRY}${fileEntry(real, stats.size, stats.mode, scope)}`);
    return;
  }
  if (!stats.isDirectory()) {
    context.entries.set(label, `${written}${LINKED_ENTRY}${OTHER}`);
    return;
  }
  if (scope.chain.includes(real) || scope.chain.length >= MAX_LINK_DEPTH) {
    context.entries.set(label, written);
    context.skipped.set(label, label);
    return;
  }
  context.entries.set(label, `${written}${LINKED_DIRECTORY}`);
  const inner = { ...scope, chain: [...scope.chain, real] };
  for (const child of readdirSync(real).sort(compareStrings))
    visit(context, inner, `${label}/${child}`, join(real, child));
}

function fileEntry(path: string, size: number, mode: number, scope: Scope): string {
  scope.budget.bytes -= size;
  const mark = (mode & MODE_MASK).toString(OCTAL_RADIX);
  return `${FILE_PREFIX}${mark}:${sha256Hex(readFileSync(path))}`;
}

function enclosing(label: string): string {
  const slash = label.lastIndexOf("/");
  return slash <= 0 ? label : label.slice(0, slash);
}
