import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import type { ActivePointer, AriConfig, Task } from "../../domain/types";
import { listTasks, readActive, readTask, recordIds, stateDirectory, taskIds } from "../store";
import { type DoctorCheck, fail, pass, quote, warn } from "./result";

const ACTIVE = "active task";
const TASKS = "tasks";
const ACTIVE_FILE = "active.json";
const MAX_INVALID_ROWS = 10;
const OCCUPYING = new Set(["active", "blocked"]);
const LIST_COMMAND = "ari list";
const RECHECK = "then run 'ari doctor' again";

export async function checkTasks(root: string, config: AriConfig): Promise<DoctorCheck[]> {
  const state = await stateDirectory(root);
  return [checkActive(root, config, state), ...checkListing(root, config)];
}

function checkActive(root: string, config: AriConfig, state: string): DoctorCheck {
  const remove = `rm ${quote(join(state, ACTIVE_FILE))}`;
  const pointer = attempt(() => readActive(state));
  if (pointer.failure !== null) {
    return fail(ACTIVE, `the pointer of this worktree cannot be read: ${pointer.failure.message}`, remove);
  }
  if (pointer.value === null) return pass(ACTIVE, "no task is active in this worktree");
  return checkPointed(root, config, pointer.value, remove);
}

function checkPointed(root: string, config: AriConfig, pointer: ActivePointer, remove: string): DoctorCheck {
  const { task: id } = pointer;
  if (!taskIds(root).includes(id)) {
    const known = recordIds(root).includes(id) ? "its contract is missing" : "no such task exists";
    return warn(ACTIVE, `the pointer of this worktree names "${id}", but ${known}`, remove);
  }
  const stored = attempt(() => readTask(root, id, config).task);
  if (stored.failure !== null || stored.value === null) {
    const failure = stored.failure ?? new Exit(`task "${id}" cannot be read`);
    return fail(
      ACTIVE,
      `the pointer of this worktree names "${id}", which cannot be read: ${failure.message}`,
      hintOf(failure),
    );
  }
  return describePointed(stored.value, remove);
}

function describePointed({ contract, record }: Task, remove: string): DoctorCheck {
  const id = contract.id;
  if (OCCUPYING.has(record.status)) return pass(ACTIVE, `${id} (${record.status}, stage ${record.stage})`);
  return warn(ACTIVE, `the pointer of this worktree names "${id}", which is ${record.status}`, remove);
}

function checkListing(root: string, config: AriConfig): DoctorCheck[] {
  const { invalid, tasks } = listTasks(root, config);
  if (invalid.length === 0) return [pass(TASKS, `${tasks.length} task(s), every contract and record is readable`)];
  const rows = invalid
    .slice(0, MAX_INVALID_ROWS)
    .map((task) => fail(`task ${task.id}`, task.problem, hintFor(task.hint)));
  const more = invalid.length - rows.length;
  return more > 0 ? [...rows, fail(TASKS, `${more} more task(s) cannot be read`, LIST_COMMAND)] : rows;
}

function attempt<T>(read: () => T): { value: T | null; failure: Exit | null } {
  try {
    return { failure: null, value: read() };
  } catch (error) {
    if (error instanceof Exit) return { failure: error, value: null };
    throw error;
  }
}

function hintOf(error: Exit): string {
  return hintFor(error.hint ?? "");
}

function hintFor(hint: string): string {
  return hint.length === 0 ? LIST_COMMAND : `${hint.replace(/\.$/, "")}, ${RECHECK}`;
}
