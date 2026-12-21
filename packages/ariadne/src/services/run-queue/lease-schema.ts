import {
  childPath,
  readBoolean,
  readEnum,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readOptional,
  readPositiveInteger,
  readString,
  ValidationError,
  withValidation,
} from "../../domain/validate";

export const LEASE_VERSION = 1;
export const LEASE_STATES = [
  "creating",
  "running",
  "waiting",
  "blocked",
  "unavailable",
  "integration",
  "leftover",
  "skipped",
] as const;
export const LEASE_STEPS = ["commit", "rebase", "conflict", "verify", "swap"] as const;

export type LeaseState = (typeof LEASE_STATES)[number];
export type LeaseStep = (typeof LEASE_STEPS)[number];
export type PersonAction = { cwd: string; command: string };
export type LeaseAgent = {
  pid: number;
  pgid: number;
  start: string | null;
  since: string;
  exited: boolean;
  history: number | null;
  lastFailureAt: string | null;
};
export type Lease = {
  version: typeof LEASE_VERSION;
  task: string;
  run: string;
  worktree: string;
  branch: string;
  fork: string;
  state: LeaseState;
  reason: string | null;
  action: PersonAction | null;
  pid: number;
  start: string | null;
  agent: LeaseAgent | null;
  commit: string | null;
  tip: string | null;
  step: LeaseStep | null;
  updated: string;
  unavailableRuns: number;
  skippedRuns: number;
  interrupted: boolean;
  interruptedRuns: number;
};

export const NO_SKIPPED_RUNS = 0;
export const NOT_INTERRUPTED = false;
export const NO_INTERRUPTED_RUNS = 0;

const LEASE_KEYS = [
  "version",
  "task",
  "run",
  "worktree",
  "branch",
  "fork",
  "state",
  "reason",
  "action",
  "pid",
  "start",
  "agent",
  "commit",
  "tip",
  "step",
  "updated",
  "unavailableRuns",
  "skippedRuns",
  "interrupted",
  "interruptedRuns",
];
const AGENT_KEYS = ["pid", "pgid", "start", "since", "exited", "history", "lastFailureAt"];
const ACTION_KEYS = ["cwd", "command"];

export function parseLease(value: unknown, file: string): Lease {
  return withValidation(`run lease ${file}`, stateHint(file), () => readLease(value));
}

export function stateHint(path: string): string {
  return `Delete ${path} if no ari run is running; the next run rebuilds what it can from the worktrees and branches`;
}

function readLease(value: unknown): Lease {
  const raw = readObject(value, "lease", LEASE_KEYS);
  const version = readPositiveInteger(raw.version, "version");
  if (version !== LEASE_VERSION) throw new ValidationError(`version ${version} is not supported`);
  return {
    action: raw.action === null ? null : readAction(raw.action, "action"),
    agent: raw.agent === null ? null : readAgent(raw.agent, "agent"),
    branch: readString(raw.branch, "branch"),
    commit: readNullableString(raw.commit, "commit"),
    fork: readString(raw.fork, "fork"),
    interrupted: readOptional(raw.interrupted, NOT_INTERRUPTED, (value) => readBoolean(value, "interrupted")),
    interruptedRuns: readOptional(raw.interruptedRuns, NO_INTERRUPTED_RUNS, (runs) =>
      readNonNegativeInteger(runs, "interruptedRuns"),
    ),
    pid: readPositiveInteger(raw.pid, "pid"),
    reason: readNullableString(raw.reason, "reason"),
    run: readString(raw.run, "run"),
    skippedRuns: readOptional(raw.skippedRuns, NO_SKIPPED_RUNS, (runs) => readNonNegativeInteger(runs, "skippedRuns")),
    start: readNullableString(raw.start, "start"),
    state: readEnum(LEASE_STATES, raw.state, "state"),
    step: raw.step === null ? null : readEnum(LEASE_STEPS, raw.step, "step"),
    task: readString(raw.task, "task"),
    tip: readNullableString(raw.tip, "tip"),
    unavailableRuns: readNonNegativeInteger(raw.unavailableRuns, "unavailableRuns"),
    updated: readString(raw.updated, "updated"),
    version: LEASE_VERSION,
    worktree: readString(raw.worktree, "worktree"),
  };
}

export function readAction(value: unknown, path: string): PersonAction {
  const raw = readObject(value, path, ACTION_KEYS);
  return {
    command: readString(raw.command, childPath(path, "command")),
    cwd: readString(raw.cwd, childPath(path, "cwd")),
  };
}

function readAgent(value: unknown, path: string): LeaseAgent {
  const raw = readObject(value, path, AGENT_KEYS);
  return {
    exited: readBoolean(raw.exited, childPath(path, "exited")),
    history:
      raw.history === undefined || raw.history === null
        ? null
        : readNonNegativeInteger(raw.history, childPath(path, "history")),
    lastFailureAt:
      raw.lastFailureAt === undefined ? null : readNullableString(raw.lastFailureAt, childPath(path, "lastFailureAt")),
    pgid: readPositiveInteger(raw.pgid, childPath(path, "pgid")),
    pid: readPositiveInteger(raw.pid, childPath(path, "pid")),
    since: readString(raw.since, childPath(path, "since")),
    start: readNullableString(raw.start, childPath(path, "start")),
  };
}
