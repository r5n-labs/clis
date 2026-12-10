import { USAGE_PARSERS, USAGE_STATUSES } from "../../domain/usage-parsers";
import {
  childPath,
  readBoolean,
  readEnum,
  readList,
  readNonNegativeInteger,
  readNullableString,
  readObject,
  readPositiveInteger,
  readString,
  ValidationError,
} from "../../domain/validate";
import type { Usage, UsageTokens } from "./usage";

export const TURNS_VERSION = 1;
export const PROCESS_ROLES = ["task", "review"] as const;
export const SETTLED_OUTCOMES = ["advanced", "done", "failed", "blocked", "waiting", "unavailable", "silent"] as const;

export type ProcessRole = (typeof PROCESS_ROLES)[number];
export type SettledOutcome = (typeof SETTLED_OUTCOMES)[number];
export type LineBase = { v: typeof TURNS_VERSION; run: string; task: string; at: string };
export type LaunchLine = LineBase & {
  type: "launch";
  n: number;
  role: ProcessRole;
  turn: number | null;
  stage: string;
  agent: string;
  model: string | null;
  command: string[];
  attempts: number;
  cwd: string;
  log: string;
};
export type ExitLine = LineBase & {
  type: "exit";
  n: number;
  role: ProcessRole;
  pid: number | null;
  pgid: number | null;
  start: string | null;
  durationMs: number | null;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  truncated: boolean;
  interrupted: boolean;
  outputBytes: number;
  usage: Usage | null;
  error: string | null;
};
export type SettledLine = LineBase & {
  type: "settled";
  turn: number | null;
  stage: string;
  outcome: SettledOutcome;
  attempts: number;
  tree: string | null;
  failing: string[];
  fault: number | null;
};
export type TurnLine = LaunchLine | ExitLine | SettledLine;

const BASE_KEYS = ["v", "type", "run", "task", "at"];
const LAUNCH_KEYS = [...BASE_KEYS, "n", "role", "turn", "stage", "agent", "model", "command", "attempts", "cwd", "log"];
const EXIT_KEYS = [
  ...BASE_KEYS,
  "n",
  "role",
  "pid",
  "pgid",
  "start",
  "durationMs",
  "exitCode",
  "signal",
  "timedOut",
  "truncated",
  "interrupted",
  "outputBytes",
  "usage",
  "error",
];
const SETTLED_KEYS = [...BASE_KEYS, "turn", "stage", "outcome", "attempts", "tree", "failing", "fault"];
const USAGE_KEYS = ["parser", "sessionId", "status", "agentTurns", "tokens", "costUsd"];
const TOKEN_KEYS = ["input", "output", "cacheRead", "cacheWrite", "reasoning"];

export function readTurnLine(value: unknown): TurnLine | null {
  try {
    return readLine(value);
  } catch (error) {
    if (error instanceof ValidationError) return null;
    throw error;
  }
}

function readLine(value: unknown): TurnLine {
  const head = readObject(value, "line", [...new Set([...LAUNCH_KEYS, ...EXIT_KEYS, ...SETTLED_KEYS])]);
  if (head.v !== TURNS_VERSION) throw new ValidationError(`v must be ${TURNS_VERSION}`);
  switch (head.type) {
    case "launch":
      return readLaunch(value);
    case "exit":
      return readExit(value);
    case "settled":
      return readSettled(value);
    default:
      throw new ValidationError("type must be launch, exit or settled");
  }
}

function readBase(raw: Record<string, unknown>): LineBase {
  return {
    at: readString(raw.at, "at"),
    run: readString(raw.run, "run"),
    task: readString(raw.task, "task"),
    v: TURNS_VERSION,
  };
}

function readLaunch(value: unknown): LaunchLine {
  const raw = readObject(value, "launch", LAUNCH_KEYS);
  return {
    ...readBase(raw),
    agent: readString(raw.agent, "agent"),
    attempts: readNonNegativeInteger(raw.attempts, "attempts"),
    command: readList(raw.command, "command", readString),
    cwd: readString(raw.cwd, "cwd"),
    log: readString(raw.log, "log"),
    model: readNullableString(raw.model, "model"),
    n: readPositiveInteger(raw.n, "n"),
    role: readEnum(PROCESS_ROLES, raw.role, "role"),
    stage: readString(raw.stage, "stage"),
    turn: nullable(raw.turn, "turn", readPositiveInteger),
    type: "launch",
  };
}

function readExit(value: unknown): ExitLine {
  const raw = readObject(value, "exit", EXIT_KEYS);
  return {
    ...readBase(raw),
    durationMs: nullable(raw.durationMs, "durationMs", readNonNegativeInteger),
    error: readNullableString(raw.error, "error"),
    exitCode: nullable(raw.exitCode, "exitCode", readInteger),
    interrupted: readBoolean(raw.interrupted, "interrupted"),
    n: readPositiveInteger(raw.n, "n"),
    outputBytes: readNonNegativeInteger(raw.outputBytes, "outputBytes"),
    pgid: nullable(raw.pgid, "pgid", readPositiveInteger),
    pid: nullable(raw.pid, "pid", readPositiveInteger),
    role: readEnum(PROCESS_ROLES, raw.role, "role"),
    signal: readNullableString(raw.signal, "signal"),
    start: readNullableString(raw.start, "start"),
    timedOut: readBoolean(raw.timedOut, "timedOut"),
    truncated: readBoolean(raw.truncated, "truncated"),
    type: "exit",
    usage: nullable(raw.usage, "usage", readUsage),
  };
}

function readSettled(value: unknown): SettledLine {
  const raw = readObject(value, "settled", SETTLED_KEYS);
  return {
    ...readBase(raw),
    attempts: readNonNegativeInteger(raw.attempts, "attempts"),
    failing: readList(raw.failing, "failing", readString),
    fault: nullable(raw.fault, "fault", readPositiveInteger),
    outcome: readEnum(SETTLED_OUTCOMES, raw.outcome, "outcome"),
    stage: readString(raw.stage, "stage"),
    tree: readNullableString(raw.tree, "tree"),
    turn: nullable(raw.turn, "turn", readPositiveInteger),
    type: "settled",
  };
}

function readUsage(value: unknown, path: string): Usage {
  const raw = readObject(value, path, USAGE_KEYS);
  return {
    agentTurns: nullable(raw.agentTurns, childPath(path, "agentTurns"), readNonNegativeInteger),
    costUsd: nullable(raw.costUsd, childPath(path, "costUsd"), readAmount),
    parser: readEnum(USAGE_PARSERS, raw.parser, childPath(path, "parser")),
    sessionId: readNullableString(raw.sessionId, childPath(path, "sessionId")),
    status: readEnum(USAGE_STATUSES, raw.status, childPath(path, "status")),
    tokens: nullable(raw.tokens, childPath(path, "tokens"), readTokens),
  };
}

function readTokens(value: unknown, path: string): UsageTokens {
  const raw = readObject(value, path, TOKEN_KEYS);
  const field = (key: string): number | null => nullable(raw[key], childPath(path, key), readNonNegativeInteger);
  return {
    cacheRead: field("cacheRead"),
    cacheWrite: field("cacheWrite"),
    input: field("input"),
    output: field("output"),
    reasoning: field("reasoning"),
  };
}

function nullable<T>(value: unknown, path: string, read: (value: unknown, path: string) => T): T | null {
  return value === null ? null : read(value, path);
}

function readInteger(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new ValidationError(`${path} must be an integer`);
  return value;
}

function readAmount(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new ValidationError(`${path} must be a non-negative number`);
  }
  return value;
}
