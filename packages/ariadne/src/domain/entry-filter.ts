import { matchesAny } from "./glob";
import { isLocalId } from "./quote";
import { globsMayOverlap } from "./scope-overlap";
import type { KnowledgeEntry, KnowledgeKind } from "./types";

const TIERS = ["committed", "local"] as const;
export type Tier = (typeof TIERS)[number];

export type EntryFilter = {
  kinds: readonly KnowledgeKind[];
  task: string | null;
  paths: readonly string[];
  tier: Tier | null;
};

export const NO_FILTER: EntryFilter = { kinds: [], paths: [], task: null, tier: null };

export function isTier(value: string): value is Tier {
  return (TIERS as readonly string[]).includes(value);
}

export function tierOf(entry: Pick<KnowledgeEntry, "id">): Tier {
  return isLocalId(entry.id) ? "local" : "committed";
}

export function needsFiles(filter: EntryFilter): boolean {
  return filter.paths.length > 0;
}

export function filterEntries(
  entries: readonly KnowledgeEntry[],
  filter: EntryFilter,
  files: readonly string[],
): KnowledgeEntry[] {
  return entries.filter((entry) => keeps(entry, filter, files));
}

export function scopesOverlap(left: readonly string[], right: readonly string[], files: readonly string[]): boolean {
  if (left.length === 0 || right.length === 0) return true;
  const globsMeet = left.some((a) => right.some((b) => globsMayOverlap(a, b)));
  return globsMeet || files.some((path) => matchesAny(path, left) && matchesAny(path, right));
}

function keeps(entry: KnowledgeEntry, filter: EntryFilter, files: readonly string[]): boolean {
  if (filter.kinds.length > 0 && !filter.kinds.includes(entry.kind)) return false;
  if (filter.task !== null && !entry.sources.includes(filter.task)) return false;
  if (filter.tier !== null && tierOf(entry) !== filter.tier) return false;
  return filter.paths.length === 0 || scopesOverlap(entry.scope, filter.paths, files);
}
