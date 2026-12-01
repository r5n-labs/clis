import { COMMIT_TYPE_ORDER, COMMIT_TYPE_ORDER_FALLBACK } from "../constants";
import {
  BUMP_ORDER,
  type BumpType,
  breakingNotes,
  type CommitInfo,
  isBreakingCommit,
  type Package,
  type Stone,
} from "../domain";
import type { ChangelogSections } from "../types";

export const SUBJECT_MAX_PACKAGES = 3;
const REASON_MAX_DEPENDENCIES = 3;
const MAX_SCOPE_PACKAGES = 3;
const NOTE_MAX_LENGTH = 240;
const BREAKING_ORDER = -1;
const ELLIPSIS = "…";
const PACKAGE_SCOPE_PREFIX = /^@[^/]+\//;

export type ReleaseChange = {
  hash?: string;
  scope?: string;
  message: string;
  packages: readonly string[];
  notes: readonly string[];
};

export type ReleaseChangeGroup = { heading: string; breaking: boolean; changes: ReleaseChange[] };

export type ReleasePackage = {
  name: string;
  from: string;
  to: string;
  bump?: BumpType;
  isPrivate: boolean;
  reason: string;
};

export type ReleaseDigest = { packages: ReleasePackage[]; groups: ReleaseChangeGroup[] };

export function orderPackagesForDisplay<T extends Pick<Package, "bump" | "isPrivate">>(packages: readonly T[]): T[] {
  return [...packages].sort((a, b) => Number(a.isPrivate) - Number(b.isPrivate) || bumpRank(a) - bumpRank(b));
}

function bumpRank({ bump }: Pick<Package, "bump">): number {
  return bump === undefined ? BUMP_ORDER.length : BUMP_ORDER.indexOf(bump);
}

export function formatVersionList(
  packages: readonly Pick<Package, "bump" | "isPrivate" | "name" | "newVersion" | "version">[],
  limit = SUBJECT_MAX_PACKAGES,
): string {
  const entries = orderPackagesForDisplay(packages).map((pkg) => `${pkg.name}@${pkg.newVersion ?? pkg.version}`);
  const shown = entries.slice(0, limit);
  const hidden = entries.length - shown.length;
  return `${shown.join(", ")}${hidden > 0 ? ` +${hidden} more` : ""}`;
}

export function expandSubjectTemplate(template: string, message: string, packages: readonly Package[]): string {
  return template
    .replace("{message}", () => message)
    .replace("{packages}", () => packages.map((pkg) => pkg.name).join(", "))
    .replace("{versions}", () => formatVersionList(packages));
}

export function buildReleaseDigest(
  stones: readonly Stone[],
  packages: readonly Package[],
  sections: ChangelogSections,
): ReleaseDigest {
  const released = new Set(packages.map((pkg) => pkg.name));
  const commits = collectCommits(stones, released);
  const manual = collectManualChanges(stones, released);
  const other = manual.length > 0 ? [{ breaking: false, changes: manual, heading: sections.other }] : [];
  return {
    groups: [...groupCommits(commits, sections), ...other],
    packages: orderPackagesForDisplay(packages).map((pkg) => describePackage(pkg, stones, commits, packages)),
  };
}

function collectCommits(stones: readonly Stone[], released: ReadonlySet<string>): CommitInfo[] {
  const byHash = new Map<string, CommitInfo>();
  for (const commit of stones.flatMap((stone) => stone.commits ?? [])) {
    const touched = commit.packages.filter((name) => released.has(name));
    if (touched.length === 0) continue;
    const existing = byHash.get(commit.hash);
    const merged = new Set([...(existing?.packages ?? []), ...touched]);
    byHash.set(commit.hash, { ...(existing ?? commit), packages: [...merged] });
  }
  return [...byHash.values()];
}

function collectManualChanges(stones: readonly Stone[], released: ReadonlySet<string>): ReleaseChange[] {
  return stones
    .filter((stone) => (stone.commits?.length ?? 0) === 0)
    .flatMap((stone) => {
      const direct = [...stone.major, ...stone.minor, ...stone.patch].filter((name) => released.has(name));
      return direct.length === 0 ? [] : [{ message: stone.message, notes: [], packages: direct }];
    });
}

function groupCommits(commits: readonly CommitInfo[], sections: ChangelogSections): ReleaseChangeGroup[] {
  const groups = new Map<string, ReleaseChangeGroup>();
  for (const commit of commits) {
    const breaking = isBreakingCommit(commit);
    const key = breaking ? "breaking" : commit.type;
    const heading = breaking ? sections.breaking : headingFor(commit.type, sections);
    const group = groups.get(key) ?? { breaking, changes: [], heading };
    group.changes.push(toChange(commit, breaking));
    groups.set(key, group);
  }
  return [...groups.entries()].sort(([a], [b]) => typeRank(a) - typeRank(b)).map(([, group]) => group);
}

function headingFor(type: string, sections: ChangelogSections): string {
  return sections[type as keyof ChangelogSections] ?? `${type} changes`;
}

function typeRank(key: string): number {
  return key === "breaking" ? BREAKING_ORDER : (COMMIT_TYPE_ORDER[key] ?? COMMIT_TYPE_ORDER_FALLBACK);
}

function toChange(commit: CommitInfo, breaking: boolean): ReleaseChange {
  return {
    hash: commit.hash,
    message: commit.message,
    notes: breaking ? breakingNotes(commit.body).map(truncateNote) : [],
    packages: commit.packages,
    scope: commit.scope,
  };
}

function truncateNote(note: string): string {
  return note.length > NOTE_MAX_LENGTH
    ? `${note.slice(0, NOTE_MAX_LENGTH - ELLIPSIS.length).trimEnd()}${ELLIPSIS}`
    : note;
}

function describePackage(
  pkg: Package,
  stones: readonly Stone[],
  commits: readonly CommitInfo[],
  released: readonly Package[],
): ReleasePackage {
  return {
    bump: pkg.bump,
    from: pkg.version,
    isPrivate: pkg.isPrivate,
    name: pkg.name,
    reason: describeReason(pkg, stones, commits, released),
    to: pkg.newVersion ?? pkg.version,
  };
}

function describeReason(
  pkg: Package,
  stones: readonly Stone[],
  commits: readonly CommitInfo[],
  released: readonly Package[],
): string {
  const own = commits.filter((commit) => commit.packages.includes(pkg.name));
  const manual = stones.filter(
    (stone) =>
      (stone.commits?.length ?? 0) === 0 && [...stone.major, ...stone.minor, ...stone.patch].includes(pkg.name),
  );
  const count = own.length + manual.length;
  if (count > 0) return describeDirect(count, own.filter((commit) => isBreakingCommit(commit)).length);

  const bumped = new Set(released.map((candidate) => candidate.name));
  const dependencies = [...new Set(pkg.workspaceDependencies.map((dependency) => dependency.name))].filter((name) =>
    bumped.has(name),
  );
  return dependencies.length === 0 ? "dependency bump" : describeDependencies(dependencies);
}

function describeDirect(count: number, breaking: number): string {
  const changes = `${count} ${count === 1 ? "change" : "changes"}`;
  return breaking > 0 ? `${changes}, ${breaking} breaking` : changes;
}

function describeDependencies(dependencies: readonly string[]): string {
  const shown = dependencies.slice(0, REASON_MAX_DEPENDENCIES);
  const hidden = dependencies.length - shown.length;
  return `updated ${shown.join(", ")}${hidden > 0 ? ` +${hidden} more` : ""}`;
}

export function formatChangeLine({ message, packages, scope }: ReleaseChange): string {
  if (scope) return `${scope}: ${message}`;
  const names = packages.slice(0, MAX_SCOPE_PACKAGES).map(shortName);
  const hidden = packages.length - names.length;
  return names.length === 0 ? message : `${message} [${names.join(", ")}${hidden > 0 ? ` +${hidden}` : ""}]`;
}

function shortName(name: string): string {
  return name.replace(PACKAGE_SCOPE_PREFIX, "");
}

export function formatReleaseCommitBody(digest: ReleaseDigest): string {
  const packages = digest.packages.map((pkg) => `- ${pkg.name}@${pkg.to}`).join("\n");
  const groups = digest.groups.map(formatGroup);
  return [packages, ...groups].join("\n\n");
}

function formatGroup(group: ReleaseChangeGroup): string {
  const lines = group.changes.flatMap((change) => [
    `- ${formatChangeLine(change)}`,
    ...change.notes.map((note) => `  ${note}`),
  ]);
  return [group.heading, ...lines].join("\n");
}
