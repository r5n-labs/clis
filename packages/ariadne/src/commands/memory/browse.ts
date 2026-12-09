import { intro, outro, select } from "@r5n/cli-core";
import { count } from "../../domain/plural";
import { isLocalId } from "../../domain/quote";
import { listEntries } from "../../services/knowledge";
import { listSnapshots } from "../../services/snapshots/query";
import { taskNotesListing } from "../../services/task-notes";
import { type Option, option, unreadable } from "./browse-format";
import { entryList, searchView } from "./browse-knowledge";
import { ask, type BrowseResult, openSession, type Session } from "./browse-session";
import { snapshotList, taskList, taskView } from "./browse-tasks";

type RootChoice = "knowledge" | "search" | "tasks" | "snapshots" | "exit";

export async function browseMemory(root: string): Promise<BrowseResult> {
  const session = await openSession(root, (opened) => ({
    entries: () => entryList(opened),
    task: (id) => taskView(opened, id),
  }));
  intro("ari memory");
  for (;;) {
    const options = await rootOptions(session);
    const choice = await ask(() => select<RootChoice>({ message: "Memory", options }));
    if (choice === null || choice === "exit") break;
    await openView(session, choice);
  }
  outro("Closed ari memory");
  return { archived: session.archived, unarchived: session.unarchived };
}

async function openView(session: Session, choice: Exclude<RootChoice, "exit">): Promise<void> {
  switch (choice) {
    case "knowledge":
      return entryList(session);
    case "search":
      return searchView(session);
    case "tasks":
      return taskList(session);
    case "snapshots":
      return snapshotList(session, null);
  }
}

async function rootOptions(session: Session): Promise<Option<RootChoice>[]> {
  const knowledge = await knowledgeHint(session);
  const tasks = await tasksHint(session.root);
  const snapshots = await snapshotsHint(session.root);
  return [
    option("knowledge", "Knowledge", knowledge.hint, !knowledge.ok),
    option("search", "Search knowledge", knowledge.ok ? undefined : knowledge.hint, !knowledge.ok),
    option("tasks", "Tasks", tasks.hint, !tasks.ok),
    option("snapshots", "Snapshots", snapshots.hint, !snapshots.ok),
    option("exit", "Exit"),
  ];
}

type Hint = { ok: boolean; hint: string };

async function readable(read: () => Promise<string> | string): Promise<Hint> {
  try {
    return { hint: await read(), ok: true };
  } catch (error) {
    return { hint: unreadable(error), ok: false };
  }
}

function knowledgeHint(session: Session): Promise<Hint> {
  return readable(() => {
    const { entries } = listEntries(session.root, session.local, { all: true });
    const active = entries.filter((entry) => entry.status === "active").length;
    const local = entries.filter((entry) => isLocalId(entry.id)).length;
    const parts = [
      `${active} active`,
      `${entries.length - active} archived`,
      ...(local === 0 ? [] : [`${local} local`]),
    ];
    return parts.join(", ");
  });
}

function tasksHint(root: string): Promise<Hint> {
  return readable(async () => {
    const { tasks } = await taskNotesListing(root);
    const notes = tasks.reduce((sum, row) => sum + row.notes, 0);
    return `${count(tasks.length, "task")}, ${count(notes, "note")}`;
  });
}

function snapshotsHint(root: string): Promise<Hint> {
  return readable(async () => `${(await listSnapshots(root)).entries.length} in this worktree`);
}
