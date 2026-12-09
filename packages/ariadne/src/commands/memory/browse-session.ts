import { Cancel, Exit, log } from "@r5n/cli-core";
import { type EntryFilter, NO_FILTER, needsFiles } from "../../domain/entry-filter";
import type { KnowledgeEntry } from "../../domain/types";
import { listEntries, repositoryFiles } from "../../services/knowledge";
import { localDirectory } from "../../services/local-knowledge";
import { byEntryOrder, visible } from "./browse-format";

export type Navigation = { entries: () => Promise<void>; task: (id: string) => Promise<void> };

export type Session = {
  root: string;
  local: string;
  filter: EntryFilter;
  all: boolean;
  archived: string[];
  unarchived: string[];
  open: Navigation;
};

export type BrowseResult = { archived: string[]; unarchived: string[] };

export async function openSession(root: string, navigation: (session: Session) => Navigation): Promise<Session> {
  const session: Session = {
    all: false,
    archived: [],
    filter: NO_FILTER,
    local: await localDirectory(root),
    open: { entries: async () => {}, task: async () => {} },
    root,
    unarchived: [],
  };
  session.open = navigation(session);
  return session;
}

export async function filteredEntries(
  session: Session,
  filter: EntryFilter = session.filter,
): Promise<KnowledgeEntry[]> {
  const files = needsFiles(filter) ? await repositoryFiles(session.root) : [];
  const { entries } = listEntries(session.root, session.local, { all: session.all, files, filter });
  return entries.sort(byEntryOrder);
}

export async function ask<T>(prompt: () => Promise<T>): Promise<T | null> {
  try {
    return await prompt();
  } catch (error) {
    if (error instanceof Cancel) return null;
    throw error;
  }
}

export async function guarded<T>(load: () => T | Promise<T>): Promise<T | null> {
  try {
    return await load();
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    log.warn(visible(error.message));
    if (error.hint) log.info(visible(error.hint));
    return null;
  }
}

export function chosenId(value: string, prefix: string): string | null {
  return value.startsWith(prefix) ? value.slice(prefix.length) : null;
}
