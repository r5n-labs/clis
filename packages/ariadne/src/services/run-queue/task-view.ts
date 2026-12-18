import { readdirSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { FATAL, SUCCESS } from "../repo";
import { ACTIVE_FILE, ARI_DIRECTORY, CONFIG_PATH, contractFile, recordFile, STATE_DIRECTORY } from "../store";
import { frozenInputsChanged, showTask, type TaskView } from "../workflow";
import { RUN_GIT_FAILED, taskGit, taskStateDirectory } from "./git";

export const TASK_UNREADABLE = "RunTaskUnreadable";

type Probe = { name: string; read: () => unknown };

const NOT_FOUND = "ENOENT";
const PACKS_PATH = join(ARI_DIRECTORY, "packs");
const PACK_EXTENSION = ".yaml";
const LINKED_WORKTREES = "worktrees";
const PARENT = "..";
const UNREADABLE_HINT = "Make it a readable file there, then run 'ari run --all' again";

export async function inTaskWorktree<T>(
  worktree: string,
  id: string,
  operation: string,
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Exit) throw error;
    const state = await gitOpens(worktree, operation, error);
    if (!isFileError(error)) throw error;
    const named = unreadableFile(worktree, operation, error, taskFiles(worktree, id));
    if (named !== null) throw named;
    throw (await taskFileFailure(worktree, operation, error, state)) ?? error;
  }
}

export function readInTaskWorktree<T>(worktree: string, id: string, operation: string, read: () => T): T {
  try {
    return read();
  } catch (error) {
    if (error instanceof Exit || !isFileError(error)) throw error;
    throw (
      unreadableFile(worktree, operation, error, taskFiles(worktree, id)) ?? fileFailure(worktree, operation, error)
    );
  }
}

export async function taskView(worktree: string, id: string): Promise<TaskView> {
  return inTaskWorktree(worktree, id, `reading task "${id}"`, () => showTask(worktree, id));
}

export async function taskInputsChanged(worktree: string, id: string): Promise<boolean> {
  return inTaskWorktree(worktree, id, `comparing the frozen inputs of task "${id}"`, () =>
    frozenInputsChanged(worktree, id),
  );
}

export async function committedStatus(worktree: string, commit: string, id: string): Promise<unknown> {
  const shown = await taskGit(worktree, ["show", `${commit}:${recordFile(id)}`], [SUCCESS, FATAL]);
  if (shown.exitCode !== SUCCESS) return null;
  try {
    const record: unknown = JSON.parse(shown.stdout);
    return typeof record === "object" && record !== null && "status" in record ? record.status : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

export function isFileError(error: unknown): error is NodeJS.ErrnoException {
  if (typeof error !== "object" || error === null || errorCode(error) === undefined) return false;
  return typeof Reflect.get(error, "syscall") === "string";
}

async function gitOpens(worktree: string, operation: string, original: unknown): Promise<string> {
  try {
    return await taskStateDirectory(worktree);
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    throw new Exit(
      `${operation} failed in ${worktree} because git cannot open it: ${error.message}`,
      error.hint,
      FAILURE_EXIT_CODE,
      { cause: original, tag: RUN_GIT_FAILED },
    );
  }
}

async function taskFileFailure(
  worktree: string,
  operation: string,
  error: NodeJS.ErrnoException,
  state: string,
): Promise<Exit | null> {
  const pointers = await pointerFiles(worktree);
  const { path } = error;
  if (path === undefined) {
    return unreadableFile(worktree, operation, error, pointers) ?? fileFailure(worktree, operation, error);
  }
  const pointer = pointers.some((probe) => probe.name === resolve(path));
  return pointer || within(worktree, path) || within(state, path) ? fileFailure(worktree, operation, error) : null;
}

function unreadableFile(worktree: string, operation: string, original: unknown, probes: Probe[]): Exit | null {
  for (const probe of probes) {
    try {
      probe.read();
    } catch (error) {
      if (errorCode(error) === NOT_FOUND) continue;
      if (!isFileError(error)) throw error;
      return unreadable(`${operation} cannot read ${probe.name}`, worktree, error, original);
    }
  }
  return null;
}

function taskFiles(worktree: string, id: string): Probe[] {
  const file = (name: string): Probe => ({ name, read: () => readFileSync(join(worktree, name)) });
  const packs: Probe = { name: PACKS_PATH, read: () => readdirSync(join(worktree, PACKS_PATH)) };
  const packFiles = entries(join(worktree, PACKS_PATH)).filter((name) => name.endsWith(PACK_EXTENSION));
  return [
    ...[CONFIG_PATH, contractFile(id), recordFile(id)].map(file),
    packs,
    ...packFiles.map((name) => file(join(PACKS_PATH, name))),
  ];
}

async function pointerFiles(worktree: string): Promise<Probe[]> {
  const common = await commonDirectory(worktree);
  if (common === null) return [];
  const linked = join(common, LINKED_WORKTREES);
  const states = [join(common, STATE_DIRECTORY), ...entries(linked).map((name) => join(linked, name, STATE_DIRECTORY))];
  return states.map((state) => {
    const path = join(state, ACTIVE_FILE);
    return { name: path, read: () => readFileSync(path) };
  });
}

async function commonDirectory(worktree: string): Promise<string | null> {
  try {
    return resolve(worktree, (await taskGit(worktree, ["rev-parse", "--git-common-dir"])).stdout.trim());
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

function entries(directory: string): string[] {
  try {
    return readdirSync(directory).sort(compareStrings);
  } catch (error) {
    if (!isFileError(error)) throw error;
    return [];
  }
}

function fileFailure(worktree: string, operation: string, error: NodeJS.ErrnoException): Exit {
  const file = error.path === undefined ? "a file" : shownPath(worktree, error.path);
  return unreadable(`${operation} cannot access ${file}`, worktree, error);
}

function shownPath(worktree: string, path: string): string {
  const here = relative(worktree, path);
  return here.length > 0 && within(worktree, path) ? here : path;
}

function within(root: string, path: string): boolean {
  const here = relative(root, path);
  return here !== PARENT && !here.startsWith(`${PARENT}${sep}`) && !isAbsolute(here);
}

function unreadable(subject: string, worktree: string, error: unknown, original: unknown = error): Exit {
  const reason = error instanceof Error ? error.message : String(error);
  return new Exit(`${subject} in ${worktree}: ${reason}`, UNREADABLE_HINT, FAILURE_EXIT_CODE, {
    cause: original,
    tag: TASK_UNREADABLE,
  });
}
