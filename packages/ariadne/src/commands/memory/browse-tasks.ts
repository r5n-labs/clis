import { note, select } from "@r5n/cli-core";
import { listSnapshots, showSnapshot } from "../../services/snapshots/query";
import { taskNotes, taskNotesListing } from "../../services/task-notes";
import { renderView } from "../snapshot-render";
import { type Option, option, snapshotOption, taskOption, unreadable, visible } from "./browse-format";
import { ask, chosenId, filteredEntries, guarded, type Session } from "./browse-session";
import { renderTaskNotes } from "./memory-render";

const TASK_PREFIX = "task:";
const SNAPSHOT_PREFIX = "snapshot:";
const BACK = "back";

export async function taskList(session: Session): Promise<void> {
  for (;;) {
    const listing = await guarded(() => taskNotesListing(session.root));
    if (listing === null) return;
    const options: Option[] = [
      ...listing.tasks.map(taskOption),
      ...listing.invalid.map(({ id, problem }) => option(`invalid:${id}`, id, unreadable(problem), true)),
      option(BACK, "Back"),
    ];
    const choice = await ask(() => select({ message: "Tasks", options }));
    if (choice === null || choice === BACK) return;
    const id = chosenId(choice, TASK_PREFIX);
    if (id !== null) await taskView(session, id);
  }
}

export async function taskView(session: Session, id: string): Promise<void> {
  for (;;) {
    const loaded = await guarded(async () => {
      const notes = await taskNotes(session.root, id);
      const entries = await filteredEntries(session, { ...session.filter, task: notes.task.id });
      return { entries: entries.length, notes };
    });
    if (loaded === null) return;
    const { notes } = loaded;
    note(renderTaskNotes(notes), visible(notes.task.id));
    const options: Option[] = [
      option(BACK, "Back"),
      option("entries", "Entries from this task", undefined, loaded.entries === 0),
      option("snapshots", "Snapshots of this task", undefined, notes.snapshots.length === 0),
    ];
    const choice = await ask(() => select({ message: visible(`Task ${notes.task.id}`), options }));
    if (choice === null || choice === BACK) return;
    if (choice === "entries") {
      session.filter = { ...session.filter, task: notes.task.id };
      await session.open.entries();
    } else if (choice === "snapshots") {
      await snapshotList(session, notes.task.id);
    }
  }
}

export async function snapshotList(session: Session, task: string | null): Promise<void> {
  const message = task === null ? "Snapshots in this worktree" : `Snapshots of ${task} in this worktree`;
  for (;;) {
    const listing = await guarded(() => listSnapshots(session.root, task === null ? {} : { task }));
    if (listing === null) return;
    const options: Option[] = [
      ...listing.entries.toReversed().map(snapshotOption),
      ...listing.unreadable.map(({ id, problem }) => option(`invalid:${id}`, id, unreadable(problem), true)),
      option(BACK, "Back"),
    ];
    const choice = await ask(() => select({ message: visible(message), options }));
    if (choice === null || choice === BACK) return;
    const id = chosenId(choice, SNAPSHOT_PREFIX);
    if (id === null) continue;
    const view = await guarded(() => showSnapshot(session.root, id));
    if (view !== null) note(renderView(view), visible(id));
  }
}
