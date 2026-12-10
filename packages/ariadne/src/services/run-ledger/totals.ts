import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { errorCode } from "@r5n/cli-core";
import type { RunPaths } from "../run-queue/paths";
import { linesTail, TAIL_WINDOW_BYTES } from "../runner";
import { readTurns } from "./turns";
import type { ExitLine, LaunchLine, SettledLine, TurnLine } from "./turns-schema";
import type { UsageTokens } from "./usage";

export type LedgerTotals = {
  turnCount: number;
  durationMs: number;
  tokens: UsageTokens | null;
  costUsd: number | null;
  usageTurns: number;
  log: string | null;
  tail: string | null;
  interruptedLog: string | null;
};

export const NO_TOTALS: LedgerTotals = {
  costUsd: null,
  durationMs: 0,
  interruptedLog: null,
  log: null,
  tail: null,
  tokens: null,
  turnCount: 0,
  usageTurns: 0,
};

const TAIL_LINES = 20;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const COST_DIGITS = 2;
const TOKEN_FIELDS = ["input", "output", "cacheRead", "cacheWrite", "reasoning"] as const;
const NOT_FOUND = "ENOENT";

export function taskTotals(paths: RunPaths, run: string, task: string, unavailable: boolean): LedgerTotals {
  const lines = readTurns(paths, run).filter((line) => line.task === task);
  const launches = lines.filter((line): line is LaunchLine => line.type === "launch");
  const exits = lines.filter((line): line is ExitLine => line.type === "exit");
  const taskExits = exits.filter((line) => line.role === "task");
  const reported = taskExits.flatMap((line) => (line.usage?.tokens ? [line.usage.tokens] : []));
  const costs = taskExits.flatMap((line) => {
    const cost = line.usage?.costUsd ?? null;
    return cost === null ? [] : [cost];
  });
  const fault = unavailable ? faultLog(lines, launches) : null;
  const newest = launches.reduce<LaunchLine | null>((top, line) => (top === null || line.n > top.n ? line : top), null);
  return {
    costUsd: costs.length === 0 ? null : costs.reduce((sum, cost) => sum + cost, 0),
    durationMs: exits.reduce((sum, line) => sum + (line.durationMs ?? 0), 0),
    interruptedLog: null,
    log: fault ?? newest?.log ?? null,
    tail: fault === null ? null : fileTail(fault),
    tokens: reported.length === 0 ? null : summedTokens(reported),
    turnCount: launches.filter((line) => line.role === "task").length,
    usageTurns: reported.length,
  };
}

export function interruptedLog(paths: RunPaths, run: string, task: string): string | null {
  const lines = readTurns(paths, run).filter((line) => line.task === task);
  const ended = new Set(lines.flatMap((line) => (line.type === "exit" ? [line.n] : [])));
  const open = lines.findLast(
    (line): line is LaunchLine => line.type === "launch" && line.role === "task" && !ended.has(line.n),
  );
  return open?.log ?? null;
}

export function totalsLines(totals: LedgerTotals): string[] {
  const seconds = Math.floor(totals.durationMs / MS_PER_SECOND);
  const time = `${Math.floor(seconds / SECONDS_PER_MINUTE)}m ${seconds % SECONDS_PER_MINUTE}s`;
  const { tokens } = totals;
  const used =
    tokens === null
      ? ""
      : `, ${(tokens.input ?? 0) + (tokens.cacheRead ?? 0)} input and ${tokens.output ?? 0} output tokens`;
  const cost = totals.costUsd === null ? "" : `, about $${totals.costUsd.toFixed(COST_DIGITS)} by the agent's estimate`;
  const log = totals.log === null ? "" : `; log ${totals.log}`;
  const tail =
    totals.tail === null || totals.log === null
      ? []
      : [`  last lines of ${totals.log}:`, ...totals.tail.split("\n").map((line) => `    ${line}`)];
  const interrupted =
    totals.interruptedLog === null
      ? []
      : [`  an earlier run stopped during this task; its output is in ${totals.interruptedLog}`];
  return [`  ${totals.turnCount} turn(s), ${time} of agent time${used}${cost}${log}`, ...tail, ...interrupted];
}

function faultLog(lines: readonly TurnLine[], launches: readonly LaunchLine[]): string | null {
  const settled = lines.findLast((line): line is SettledLine => line.type === "settled");
  if (settled === undefined || settled.fault === null) return null;
  return launches.find((line) => line.n === settled.fault)?.log ?? null;
}

function summedTokens(reported: readonly UsageTokens[]): UsageTokens {
  const field = (key: (typeof TOKEN_FIELDS)[number]): number | null =>
    reported.reduce<number | null>((sum, tokens) => {
      const value = tokens[key];
      return value === null ? sum : (sum ?? 0) + value;
    }, null);
  return {
    cacheRead: field("cacheRead"),
    cacheWrite: field("cacheWrite"),
    input: field("input"),
    output: field("output"),
    reasoning: field("reasoning"),
  };
}

function fileTail(path: string): string | null {
  let descriptor: number;
  try {
    descriptor = openSync(path, "r");
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return null;
    throw error;
  }
  try {
    const { size } = fstatSync(descriptor);
    const length = Math.min(size, TAIL_WINDOW_BYTES);
    const window = Buffer.alloc(length);
    readSync(descriptor, window, 0, length, size - length);
    return linesTail(window, TAIL_LINES);
  } finally {
    closeSync(descriptor);
  }
}
