import {
  chmodSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { errorCode } from "@r5n/cli-core";
import { stableLine } from "../../domain/json";
import { withLock } from "../record-lock";
import { type RunPaths, runLockPath } from "../run-queue/paths";
import { type LaunchLine, readTurnLine, type TurnLine } from "./turns-schema";

export const PRIVATE_FILE_MODE = 0o600;
export const PRIVATE_DIRECTORY_MODE = 0o700;
export const TURNS_EXTENSION = ".jsonl";

type Unnumbered = Omit<LaunchLine, "n" | "log">;

const TURNS_LOCK = "turns";
const NEWLINE = "\n";
const NEWLINE_BYTE = 10;
const NOT_FOUND = "ENOENT";

export function turnsFile(paths: RunPaths, run: string): string {
  return join(paths.turns, `${run}${TURNS_EXTENSION}`);
}

export function withTurnsLock<T>(paths: RunPaths, use: () => T): T {
  return withLock(runLockPath(paths, TURNS_LOCK), "the run's turns file", use);
}

export function privateDirectory(path: string): void {
  mkdirSync(path, { mode: PRIVATE_DIRECTORY_MODE, recursive: true });
  chmodSync(path, PRIVATE_DIRECTORY_MODE);
}

export function appendTurn(paths: RunPaths, line: TurnLine): void {
  withTurnsLock(paths, () => appendLocked(paths, line));
}

export function appendLaunch(paths: RunPaths, line: Unnumbered, logOf: (n: number) => string): LaunchLine {
  return withTurnsLock(paths, () => {
    const earlier = readLines(turnsFile(paths, line.run)).filter(
      (entry) => entry.type === "launch" && entry.task === line.task,
    ).length;
    const n = earlier + 1;
    const launch: LaunchLine = { ...line, log: logOf(n), n };
    appendLocked(paths, launch);
    return launch;
  });
}

export function readTurns(paths: RunPaths, run: string): TurnLine[] {
  return readLines(turnsFile(paths, run));
}

export function readLines(path: string): TurnLine[] {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (errorCode(error) === NOT_FOUND) return [];
    throw error;
  }
  return text.split(NEWLINE).flatMap((source) => {
    const line = readTurnLine(parsedLine(source));
    return line === null ? [] : [line];
  });
}

export function openTaskTurn(lines: readonly TurnLine[], task: string): LaunchLine | null {
  const ended = new Set(lines.flatMap((line) => (line.type === "exit" && line.task === task ? [line.n] : [])));
  return (
    lines.findLast(
      (line): line is LaunchLine =>
        line.type === "launch" && line.task === task && line.role === "task" && !ended.has(line.n),
    ) ?? null
  );
}

export function turnsFileExists(paths: RunPaths, run: string): boolean {
  return existsSync(turnsFile(paths, run));
}

function appendLocked(paths: RunPaths, line: TurnLine): void {
  privateDirectory(paths.turns);
  const descriptor = openSync(turnsFile(paths, line.run), "a+", PRIVATE_FILE_MODE);
  try {
    const { size } = fstatSync(descriptor);
    const text = stableLine(line);
    writeSync(descriptor, size > 0 && !endsWithNewline(descriptor, size) ? `${NEWLINE}${text}` : text);
  } finally {
    closeSync(descriptor);
  }
}

function endsWithNewline(descriptor: number, size: number): boolean {
  const last = Buffer.alloc(1);
  readSync(descriptor, last, 0, 1, size - 1);
  return last[0] === NEWLINE_BYTE;
}

function parsedLine(source: string): unknown {
  if (source.trim().length === 0) return null;
  try {
    return JSON.parse(source);
  } catch {
    return null;
  }
}
