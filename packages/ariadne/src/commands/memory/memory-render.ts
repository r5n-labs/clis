import type { KnowledgeEntry } from "../../domain/types";
import type { KnowledgeListing, KnowledgeSearch, KnowledgeView } from "../../services/knowledge";

const SCORE_DECIMALS = 2;

export function renderEntries(listing: KnowledgeListing): string {
  return listing.entries.length === 0 ? "No knowledge entries" : listing.entries.map(summary).join("\n");
}

export function renderSearch(search: KnowledgeSearch): string {
  if (search.matches.length === 0) return `No knowledge entry matches "${search.query}"`;
  return search.matches.map((match) => `${match.score.toFixed(SCORE_DECIMALS)} ${summary(match.entry)}`).join("\n");
}

export function renderEntry(view: KnowledgeView): string {
  const { entry } = view;
  const list = (values: readonly string[]): string => (values.length === 0 ? "none" : values.join(", "));
  return [
    `${entry.id} (${entry.kind}, ${entry.status})`,
    `Scope: ${list(entry.scope)}`,
    `Sources: ${list(entry.sources)}`,
    `Created: ${entry.created}`,
    `Used by done tasks: ${view.uses}`,
    ...(entry.supersedes.length === 0 ? [] : [`Supersedes: ${list(entry.supersedes)}`]),
    ...(entry.supersededBy === null ? [] : [`Superseded by: ${entry.supersededBy}`]),
    "",
    entry.text,
  ].join("\n");
}

function summary(entry: KnowledgeEntry): string {
  const status = entry.status === "active" ? "" : ` [${entry.status}]`;
  const firstLine = entry.text.split("\n")[0] ?? "";
  return `${entry.id} (${entry.kind})${status}: ${firstLine}`;
}
