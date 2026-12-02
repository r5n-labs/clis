import { args, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import type { KnowledgeEntry } from "../../domain/types";
import { knowledgeSearchDocument } from "../../services/documents";
import {
  archiveKnowledge,
  type KnowledgeListing,
  type KnowledgeSearch,
  type KnowledgeView,
  listEntries,
  showKnowledge,
} from "../../services/knowledge";
import { restoreKnowledge } from "../../services/sleep-undo";
import { listTasks } from "../../services/workflow";
import { projectRoot } from "../shared";

const WORD_SEPARATOR = " ";

const knowledgeList = defineCommand({
  name: "list",
  description: "List project knowledge entries",
  args: args({ all: { default: false, description: "Include archived entries", type: "boolean" } }),
  json: true,
  examples: ["ari knowledge list", "ari knowledge list --all --json"],
  run: async (ctx) => {
    const listing = listEntries(await projectRoot(), { all: ctx.args.all });
    ctx.output.result(listing, renderListing);
  },
});

const knowledgeSearch = defineCommand({
  name: "search",
  description: "Rank knowledge entries against a query with BM25",
  args: args({ all: { default: false, description: "Include archived entries", type: "boolean" } }),
  positionals: positionals({ query: { description: "Words to search for", required: true, variadic: true } }),
  json: true,
  examples: ["ari knowledge search profile resolution"],
  run: async (ctx) => {
    const query = ctx.positionals.query.join(WORD_SEPARATOR);
    const search = knowledgeSearchDocument(await projectRoot(), query, ctx.args.all);
    ctx.output.result(search, renderSearch);
  },
});

const knowledgeShow = defineCommand({
  name: "show",
  description: "Show one knowledge entry and how many done tasks used it",
  positionals: positionals({ id: { description: "Knowledge entry id", required: true } }),
  json: true,
  run: async (ctx) => {
    const root = await projectRoot();
    const { tasks } = await listTasks(root);
    ctx.output.result(showKnowledge(root, ctx.positionals.id, tasks), renderView);
  },
});

const knowledgeArchive = defineCommand({
  name: "archive",
  description: "Archive a knowledge entry",
  args: args({ force: { default: false, description: "Allow archiving a constraint or decision", type: "boolean" } }),
  positionals: positionals({ id: { description: "Knowledge entry id", required: true } }),
  json: true,
  run: async (ctx) => {
    const root = await projectRoot();
    const entry = archiveKnowledge(root, ctx.positionals.id, { force: ctx.args.force });
    ctx.output.result(entry, (archived) => `Archived ${archived.kind} ${archived.id}`);
  },
});

const knowledgeRestore = defineCommand({
  name: "restore",
  description: "Restore an archived knowledge entry, byte for byte when the sleep ledger holds its original",
  positionals: positionals({ id: { description: "Knowledge entry id", required: true } }),
  json: true,
  examples: ["ari knowledge restore build-uses-bun"],
  run: async (ctx) => {
    const entry = await restoreKnowledge(await projectRoot(), ctx.positionals.id);
    ctx.output.result(entry, (restored) => `Restored ${restored.kind} ${restored.id}`);
  },
});

export const knowledge = defineCommand({
  name: "knowledge",
  description: "List, search, show, archive and restore project knowledge",
  subcommands: [knowledgeList, knowledgeSearch, knowledgeShow, knowledgeArchive, knowledgeRestore],
});

function summary(entry: KnowledgeEntry): string {
  const status = entry.status === "active" ? "" : ` [${entry.status}]`;
  const firstLine = entry.text.split("\n")[0] ?? "";
  return `${entry.id} (${entry.kind})${status}: ${firstLine}`;
}

function renderListing(listing: KnowledgeListing): string {
  return listing.entries.length === 0 ? "No knowledge entries" : listing.entries.map(summary).join("\n");
}

function renderSearch(search: KnowledgeSearch): string {
  if (search.matches.length === 0) return `No knowledge entry matches "${search.query}"`;
  return search.matches.map((match) => `${match.score.toFixed(2)} ${summary(match.entry)}`).join("\n");
}

function renderView(view: KnowledgeView): string {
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
