import { confirm, log, multiselect, note, select, text } from "@r5n/cli-core";
import { isTier, NO_FILTER, needsFiles, type Tier } from "../../domain/entry-filter";
import { KNOWLEDGE_KINDS } from "../../domain/knowledge";
import type { KnowledgeEntry, KnowledgeKind } from "../../domain/types";
import {
  archiveKnowledge,
  isProtected,
  repositoryFiles,
  searchKnowledge,
  showKnowledge,
} from "../../services/knowledge";
import { restoreKnowledge } from "../../services/sleep-undo";
import { taskIds } from "../../services/store";
import { taskNotesListing } from "../../services/task-notes";
import { listTasks } from "../../services/workflow";
import { entryOption, filterSummary, type Option, option, visible } from "./browse-format";
import { ask, chosenId, filteredEntries, guarded, type Session } from "./browse-session";
import { parsePaths } from "./memory-modes";
import { renderArchived, renderEntry, renderUnarchived } from "./memory-render";

type FilterChoice = "kinds" | "status" | "tier" | "task" | "paths" | "clear" | "back";
type TierChoice = Tier | "both";
type StatusChoice = "active" | "all";

const ENTRY_PREFIX = "entry:";
const TASK_PREFIX = "task:";
const ANY_TASK = "any";
const BACK = "back";
const LIST_SEPARATOR = ",";

export async function entryList(session: Session): Promise<void> {
  for (;;) {
    const entries = await guarded(() => filteredEntries(session));
    if (entries === null) return;
    const options: Option[] = [
      option("filter", "Filter", filterSummary(session.filter, session.all)),
      ...entries.map((entry) => entryOption(entry)),
      option(BACK, "Back"),
    ];
    const choice = await ask(() => select({ message: "Knowledge entries", options }));
    if (choice === null || choice === BACK) return;
    if (choice === "filter") {
      await filters(session);
      continue;
    }
    const id = chosenId(choice, ENTRY_PREFIX);
    if (id !== null) await entryView(session, id);
  }
}

export async function searchView(session: Session): Promise<void> {
  const words = await ask(() => text({ message: "Search knowledge for" }));
  const query = words?.trim() ?? "";
  if (query.length === 0) return;
  for (;;) {
    const search = await guarded(async () => {
      const files = needsFiles(session.filter) ? await repositoryFiles(session.root) : [];
      const options = { all: session.all, files, filter: session.filter };
      return searchKnowledge(session.root, session.local, query, options);
    });
    if (search === null) return;
    if (search.matches.length === 0) {
      log.info(visible(`No knowledge entry matches "${query}"`));
      return;
    }
    const options: Option[] = [
      ...search.matches.map(({ entry, score }) => entryOption(entry, `score ${score}, `)),
      option(BACK, "Back"),
    ];
    const choice = await ask(() => select({ message: visible(`Matches for "${query}"`), options }));
    if (choice === null || choice === BACK) return;
    const id = chosenId(choice, ENTRY_PREFIX);
    if (id !== null) await entryView(session, id);
  }
}

export async function entryView(session: Session, id: string): Promise<void> {
  for (;;) {
    const loaded = await guarded(async () => {
      const { tasks } = await listTasks(session.root);
      return { known: taskIds(session.root), view: showKnowledge(session.root, session.local, id, tasks) };
    });
    if (loaded === null) return;
    const { entry } = loaded.view;
    note(renderEntry(loaded.view), visible(entry.id));
    const action = entry.status === "active" ? option("archive", "Archive") : option("unarchive", "Unarchive");
    const tasks = entry.sources.filter((source) => loaded.known.includes(source));
    const options: Option[] = [
      option(BACK, "Back"),
      action,
      ...tasks.map((task) => option(`${TASK_PREFIX}${task}`, `Open task ${task}`)),
    ];
    const choice = await ask(() => select({ message: visible(`Entry ${entry.id}`), options }));
    if (choice === null || choice === BACK) return;
    if (choice === "archive") await archive(session, entry);
    else if (choice === "unarchive") await unarchive(session, entry);
    else {
      const task = chosenId(choice, TASK_PREFIX);
      if (task !== null) await session.open.task(task);
    }
  }
}

async function archive(session: Session, entry: KnowledgeEntry): Promise<void> {
  const force = isProtected(entry);
  if (force) {
    const message = `Archive the ${entry.kind} ${entry.id}? Constraints and decisions are archived only on purpose.`;
    const sure = await ask(() => confirm({ initialValue: false, message: visible(message) }));
    if (sure !== true) return;
  }
  const done = await guarded(() => archiveKnowledge(session.root, session.local, entry.id, { force }));
  if (done === null) return;
  session.archived.push(done.id);
  log.success(visible(renderArchived(done)));
}

async function unarchive(session: Session, entry: KnowledgeEntry): Promise<void> {
  const done = await guarded(() => restoreKnowledge(session.root, session.local, entry.id));
  if (done === null) return;
  session.unarchived.push(done.id);
  log.success(visible(renderUnarchived(done)));
}

async function filters(session: Session): Promise<void> {
  for (;;) {
    const { filter } = session;
    const options: Option<FilterChoice>[] = [
      option("kinds", "Kinds", filter.kinds.length === 0 ? "all" : filter.kinds.join(", ")),
      option("status", "Status", session.all ? "active and archived" : "active only"),
      option("tier", "Tier", filter.tier ?? "committed and local"),
      option("task", "Task", filter.task ?? "any task"),
      option("paths", "Paths", filter.paths.length === 0 ? "all paths" : filter.paths.join(", ")),
      option("clear", "Clear filters", filterSummary(filter, session.all)),
      option(BACK, "Back"),
    ];
    const choice = await ask(() => select<FilterChoice>({ message: "Filter knowledge", options }));
    if (choice === null || choice === BACK) return;
    await changeFilter(session, choice);
  }
}

async function changeFilter(session: Session, choice: Exclude<FilterChoice, "back">): Promise<void> {
  switch (choice) {
    case "kinds":
      return chooseKinds(session);
    case "status":
      return chooseStatus(session);
    case "tier":
      return chooseTier(session);
    case "task":
      return chooseTask(session);
    case "paths":
      return choosePaths(session);
    case "clear":
      session.filter = NO_FILTER;
      session.all = false;
      return;
  }
}

async function chooseKinds(session: Session): Promise<void> {
  const kinds = await ask(() =>
    multiselect<KnowledgeKind>({
      initialValues: [...session.filter.kinds],
      message: "Kinds to show",
      options: KNOWLEDGE_KINDS.map((kind) => option(kind, kind)),
      required: false,
    }),
  );
  if (kinds === null) return;
  const chosen = KNOWLEDGE_KINDS.filter((kind) => kinds.includes(kind));
  session.filter = { ...session.filter, kinds: chosen.length === KNOWLEDGE_KINDS.length ? [] : chosen };
}

async function chooseStatus(session: Session): Promise<void> {
  const options: Option<StatusChoice>[] = [option("active", "Active only"), option("all", "Active and archived")];
  const initialValue: StatusChoice = session.all ? "all" : "active";
  const status = await ask(() => select<StatusChoice>({ initialValue, message: "Entries to show", options }));
  if (status !== null) session.all = status === "all";
}

async function chooseTier(session: Session): Promise<void> {
  const options: Option<TierChoice>[] = [
    option("both", "Committed and local"),
    option("committed", "Committed only"),
    option("local", "Local only"),
  ];
  const initialValue: TierChoice = session.filter.tier ?? "both";
  const tier = await ask(() => select<TierChoice>({ initialValue, message: "Tier to show", options }));
  if (tier !== null) session.filter = { ...session.filter, tier: isTier(tier) ? tier : null };
}

async function chooseTask(session: Session): Promise<void> {
  const listing = await guarded(() => taskNotesListing(session.root));
  if (listing === null) return;
  const options: Option[] = [
    option(ANY_TASK, "Any task"),
    ...listing.tasks.map((row) => option(`${TASK_PREFIX}${row.id}`, row.id, `${row.status}, ${row.title}`)),
  ];
  const initialValue = session.filter.task === null ? ANY_TASK : `${TASK_PREFIX}${session.filter.task}`;
  const choice = await ask(() => select({ initialValue, message: "Entries from task", options }));
  if (choice === null) return;
  session.filter = { ...session.filter, task: chosenId(choice, TASK_PREFIX) };
}

async function choosePaths(session: Session): Promise<void> {
  const answer = await ask(() =>
    text({
      initialValue: session.filter.paths.join(LIST_SEPARATOR),
      message: "Entries that apply to these paths",
      placeholder: "src/**,docs/*.md",
    }),
  );
  if (answer === null) return;
  const value = answer ?? "";
  if (value.trim().length === 0) {
    session.filter = { ...session.filter, paths: [] };
    return;
  }
  const paths = await guarded(() => parsePaths(value));
  if (paths !== null) session.filter = { ...session.filter, paths };
}
