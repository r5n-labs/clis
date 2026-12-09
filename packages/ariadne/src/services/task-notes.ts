import { compareStrings } from "../domain/compare";
import type { InvalidTask } from "../domain/next";
import type { KnowledgeEntry, Task, TaskRecord, TaskStatus } from "../domain/types";
import { listEntries } from "./knowledge";
import { localDirectory } from "./local-knowledge";
import { listSnapshots, type SnapshotRow } from "./snapshots/query";
import { readConfig, readTask } from "./store";
import { listTasks } from "./workflow";

export type TaskNotesRow = {
  id: string;
  title: string;
  status: TaskStatus;
  pack: string;
  latest: string;
  notes: number;
  unpromoted: number;
  answers: number;
  entries: number;
  used: number;
};
export type TaskNotesListing = { tasks: TaskNotesRow[]; invalid: InvalidTask[] };
export type TaskNote = { index: number; at: string; text: string; promoted: boolean };
export type TaskAnswer = {
  question: string | null;
  askedAt: string | null;
  answer: string | null;
  answeredAt: string | null;
};
export type TaskNotes = {
  task: { id: string; title: string; status: TaskStatus; pack: string; scope: string[] };
  notes: TaskNote[];
  answers: TaskAnswer[];
  entries: KnowledgeEntry[];
  used: string[];
  snapshots: SnapshotRow[];
};

export async function taskNotesListing(root: string): Promise<TaskNotesListing> {
  const { invalid, tasks } = await listTasks(root);
  const entries = await allEntries(root);
  const rows = tasks.map((task) => rowOf(task, entries)).sort(byLatest);
  return { invalid, tasks: rows };
}

export async function taskNotes(root: string, id: string): Promise<TaskNotes> {
  const { task } = readTask(root, id, readConfig(root));
  const { contract, record } = task;
  const entries = (await allEntries(root)).filter((entry) => entry.sources.includes(contract.id));
  const { entries: snapshots } = await listSnapshots(root, { task: contract.id });
  return {
    answers: answersOf(record),
    entries,
    notes: record.notes.map((note, index) => ({ at: note.at, index, promoted: note.promoted, text: note.text })),
    snapshots,
    task: {
      id: contract.id,
      pack: contract.pack,
      scope: [...contract.scope],
      status: record.status,
      title: contract.title,
    },
    used: [...record.knowledgeUsed],
  };
}

export function latestActivity(record: TaskRecord): string {
  const times = [...record.history.map((event) => event.at), ...record.notes.map((note) => note.at)];
  return times.reduce((latest, at) => (at > latest ? at : latest), "");
}

export function answersOf(record: TaskRecord): TaskAnswer[] {
  const pairs: TaskAnswer[] = [];
  for (const event of record.history) {
    if (event.type === "blocked") {
      pairs.push({ answer: null, answeredAt: null, askedAt: event.at, question: event.detail });
      continue;
    }
    if (event.type !== "resolved") continue;
    const open = pairs.findLast((pair) => pair.askedAt !== null && pair.answeredAt === null);
    if (open === undefined) {
      pairs.push({ answer: event.detail, answeredAt: event.at, askedAt: null, question: null });
      continue;
    }
    open.answer = event.detail;
    open.answeredAt = event.at;
  }
  return pairs;
}

async function allEntries(root: string): Promise<KnowledgeEntry[]> {
  return listEntries(root, await localDirectory(root), { all: true }).entries;
}

function rowOf(task: Task, entries: readonly KnowledgeEntry[]): TaskNotesRow {
  const { contract, record } = task;
  return {
    answers: answersOf(record).length,
    entries: entries.filter((entry) => entry.sources.includes(contract.id)).length,
    id: contract.id,
    latest: latestActivity(record),
    notes: record.notes.length,
    pack: contract.pack,
    status: record.status,
    title: contract.title,
    unpromoted: record.notes.filter((note) => !note.promoted).length,
    used: record.knowledgeUsed.length,
  };
}

function byLatest(left: TaskNotesRow, right: TaskNotesRow): number {
  return compareStrings(right.latest, left.latest) || compareStrings(left.id, right.id);
}
