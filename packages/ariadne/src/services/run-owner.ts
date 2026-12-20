import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Exit, errorCode, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { stableStringify } from "../domain/json";
import {
  childPath,
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  ValidationError,
  withValidation,
} from "../domain/validate";
import type { Clock } from "./clock";
import {
  currentProcess,
  type GroupIdentity,
  groupState,
  ownerAlive,
  type ProcessIdentity,
  stopProvenGroup,
} from "./process-identity";
import { withLock } from "./record-lock";
import type { LoopHooks, RunResume } from "./run-loop";
import { RUN_IN_PROGRESS } from "./run-queue/lock";
import { sameOwner } from "./run-queue/recovery";
import { stateDirectory, writeAtomically } from "./store";

export type RunOwner = {
  version: typeof OWNER_VERSION;
  pid: number;
  start: string | null;
  startedAt: string;
  agent: GroupIdentity | null;
};
export type CheckoutHold = { hooks: LoopHooks; resume?: RunResume; release: () => void };

type Owned = { path: string; lock: string; me: ProcessIdentity };

const OWNER_VERSION = 1;
const OWNER_FILE = "run-owner.json";
const OWNER_LOCK = join("locks", "run-owner.lock");
const OWNER_KEYS = ["version", "pid", "start", "startedAt", "agent"];
const AGENT_KEYS = ["pgid", "pid", "start"];
const OWNER_SUBJECT = "the run owner of this checkout";
const NOT_FOUND = "ENOENT";

export async function holdCheckout(root: string, clock: Clock): Promise<CheckoutHold> {
  const state = await stateDirectory(root);
  const owned: Owned = { lock: join(state, OWNER_LOCK), me: currentProcess(), path: join(state, OWNER_FILE) };
  const orphan = withLock(owned.lock, OWNER_SUBJECT, () => {
    const current = readOwner(owned.path);
    if (current !== null && !sameOwner(current, owned.me) && ownerAlive(current)) throw inProgress(current);
    const left = current?.agent ?? null;
    if (left !== null && groupState(left) === "members") throw groupInProgress(left);
    writeOwner(owned, clock(), null);
    return left;
  });
  const hold = { hooks: ownerHooks(owned), release: () => release(owned) };
  return orphan !== null && (await stopProvenGroup(orphan)) ? { ...hold, resume: "interrupted" } : hold;
}

function ownerHooks(owned: Owned): LoopHooks {
  return {
    onSettled: () => recordAgent(owned, null),
    onSpawn: (group) => recordAgent(owned, { pgid: group.pgid, pid: group.pid, start: group.start }),
  };
}

function recordAgent(owned: Owned, agent: GroupIdentity | null): void {
  withLock(owned.lock, OWNER_SUBJECT, () => {
    const current = readOwner(owned.path);
    if (current !== null && sameOwner(current, owned.me)) writeOwner(owned, current.startedAt, agent);
  });
}

function writeOwner(owned: Owned, startedAt: string, agent: GroupIdentity | null): void {
  const owner: RunOwner = { agent, pid: owned.me.pid, start: owned.me.start, startedAt, version: OWNER_VERSION };
  writeAtomically(owned.path, stableStringify(owner));
}

function release(owned: Owned): void {
  withLock(owned.lock, OWNER_SUBJECT, () => {
    const current = readOwner(owned.path);
    if (current !== null && sameOwner(current, owned.me)) rmSync(owned.path, { force: true });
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
      agent: raw.agent === null ? null : readAgent(raw.agent, "agent"),
      pid: readPositiveInteger(raw.pid, "pid"),
      start: readNullableString(raw.start, "start"),
      startedAt: readString(raw.startedAt, "startedAt"),
      version: OWNER_VERSION,
    };
  });
}

function readAgent(value: unknown, path: string): GroupIdentity {
  const raw = readObject(value, path, AGENT_KEYS);
  return {
    pgid: readPositiveInteger(raw.pgid, childPath(path, "pgid")),
    pid: readPositiveInteger(raw.pid, childPath(path, "pid")),
    start: readNullableString(raw.start, childPath(path, "start")),
  };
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

function groupInProgress(agent: GroupIdentity): Exit {
  return new Exit(
    `The agent group ${agent.pgid} of an ari run that ended is still running in this checkout`,
    "Wait for it to end, then run 'ari run' again",
    FAILURE_EXIT_CODE,
    { tag: RUN_IN_PROGRESS },
  );
}
