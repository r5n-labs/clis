import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { stableStringify } from "../domain/json";
import {
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  ValidationError,
  withValidation,
} from "../domain/validate";
import type { Clock } from "./clock";
import { currentProcess, ownerAlive, type ProcessIdentity } from "./process-identity";
import { withLock } from "./record-lock";
import { RUN_IN_PROGRESS } from "./run-queue/lock";
import { sameOwner } from "./run-queue/recovery";
import { stateDirectory, writeAtomically } from "./store";

export type RunOwner = { version: typeof OWNER_VERSION; pid: number; start: string | null; startedAt: string };
export type CheckoutHold = { release: () => void };

const OWNER_VERSION = 1;
const OWNER_FILE = "run-owner.json";
const OWNER_LOCK = join("locks", "run-owner.lock");
const OWNER_KEYS = ["version", "pid", "start", "startedAt"];
const OWNER_SUBJECT = "the run owner of this checkout";
const NOT_FOUND = "ENOENT";

export async function holdCheckout(root: string, clock: Clock): Promise<CheckoutHold> {
  const state = await stateDirectory(root);
  const path = join(state, OWNER_FILE);
  const me = currentProcess();
  withLock(join(state, OWNER_LOCK), OWNER_SUBJECT, () => {
    const current = readOwner(path);
    if (current !== null && !sameOwner(current, me) && ownerAlive(current)) throw inProgress(current);
    const owner: RunOwner = { pid: me.pid, start: me.start, startedAt: clock(), version: OWNER_VERSION };
    writeAtomically(path, stableStringify(owner));
  });
  return { release: () => release(state, path, me) };
}

function release(state: string, path: string, me: ProcessIdentity): void {
  withLock(join(state, OWNER_LOCK), OWNER_SUBJECT, () => {
    const current = readOwner(path);
    if (current !== null && sameOwner(current, me)) rmSync(path, { force: true });
  });
}

function readOwner(path: string): RunOwner | null {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    throw error;
  }
  const hint = `Delete ${path} if no ari run is running in this checkout`;
  return withValidation(`run owner ${path}`, hint, () => {
    const raw = readObject(parsed(text, path), "owner", OWNER_KEYS);
    const version = readPositiveInteger(raw.version, "version");
    if (version !== OWNER_VERSION) throw new ValidationError(`version ${version} is not supported`);
    return {
      pid: readPositiveInteger(raw.pid, "pid"),
      start: readNullableString(raw.start, "start"),
      startedAt: readString(raw.startedAt, "startedAt"),
      version: OWNER_VERSION,
    };
  });
}

function parsed(text: string, path: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new ValidationError(`${path} is not valid JSON`);
  }
}

function inProgress(owner: RunOwner): Exit {
  return new Exit(
    `Another ari run (pid ${owner.pid}, started ${owner.startedAt}) is driving a task in this checkout`,
    "Wait for it to end, then run 'ari run' again",
    FAILURE_EXIT_CODE,
    { tag: RUN_IN_PROGRESS },
  );
}
