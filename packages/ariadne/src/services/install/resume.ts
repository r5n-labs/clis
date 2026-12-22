import { Exit } from "@r5n/cli-core";
import { startCommand } from "../../domain/commands";
import type { Task } from "../../domain/types";
import { readSleepFacts } from "../sleep";
import { sleepDue } from "../sleep-due";
import { changesKnowledge, isNoteSupersede, isWorkEntry, readLedger, undoneBy } from "../sleep-ledger";
import { listTasks, readActive, readConfig, stateDirectory } from "../store";
import { claimsElsewhere } from "../worktrees";

const MAX_ADOPTED = 3;
const OCCUPYING = new Set(["active", "blocked"]);

export async function resumeCommands(root: string): Promise<string[]> {
  const config = await quietly(() => readConfig(root));
  if (config === null) return [];
  const state = await stateDirectory(root);
  const listing = await quietly(() => listTasks(root, config));
  const tasks = listing?.tasks ?? [];
  const pointed = (await quietly(() => readActive(state)))?.task ?? null;
  const orphans = await unclaimed(root, tasks, pointed);
  const holdsHere = tasks.some((task) => task.contract.id === pointed && OCCUPYING.has(task.record.status));
  const known = tasks.length + (listing?.invalid.length ?? 0) > 0;
  return [
    "ari next",
    ...(known ? ["ari task"] : []),
    ...orphans.slice(0, MAX_ADOPTED).map((id) => startCommand(id)),
    ...(holdsHere ? ["ari context"] : []),
    ...(await memoryCommands(root, state)),
  ];
}

async function unclaimed(root: string, tasks: readonly Task[], pointed: string | null): Promise<string[]> {
  const occupying = tasks.filter((task) => OCCUPYING.has(task.record.status) && task.contract.id !== pointed);
  if (occupying.length === 0) return [];
  const claimed = await claimsOrNone(root);
  return occupying.map((task) => task.contract.id).filter((id) => !claimed.has(id));
}

async function claimsOrNone(root: string): Promise<Map<string, string>> {
  try {
    return await claimsElsewhere(root);
  } catch {
    return new Map();
  }
}

async function memoryCommands(root: string, state: string): Promise<string[]> {
  const due = await quietly(() => sleepDueNow(root));
  const undoable = await quietly(() => hasUndoableSleep(state));
  return [...(due === true ? ["ari memory --sleep"] : []), ...(undoable === true ? ["ari memory --sleep --undo"] : [])];
}

async function sleepDueNow(root: string): Promise<boolean> {
  return sleepDue(await readSleepFacts(root, { candidates: false })).due;
}

function hasUndoableSleep(state: string): boolean {
  const entries = readLedger(state);
  const undone = undoneBy(entries);
  return entries.some(
    (entry) => isWorkEntry(entry) && !undone.has(entry.id) && changesKnowledge(entry) && !isNoteSupersede(entry),
  );
}

async function quietly<T>(read: () => T | Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}
