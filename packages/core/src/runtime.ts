import { Console } from "node:console";
import { Writable } from "node:stream";
import { format, stripVTControlCharacters } from "node:util";
import { jsonMode } from "./json-mode";
import { supportsColour } from "./util/color";

type StdoutWrite = typeof process.stdout.write;
type ConsoleWriteChunk = Parameters<typeof console.write>[number];

const JSON_INDENT = 2;
const STDERR_CONSOLE_METHODS = [
  "clear",
  "count",
  "countReset",
  "debug",
  "dir",
  "dirxml",
  "group",
  "groupCollapsed",
  "groupEnd",
  "info",
  "log",
  "table",
] as const satisfies readonly (keyof Console)[];
const REDIRECTED_CONSOLE_METHODS = [...STDERR_CONSOLE_METHODS, "trace", "write"] as const;
const TRACE_HEADER_LINES = 1;
const BROKEN_PIPE = "EPIPE";
const LOST_TERMINAL = "EIO";

type RuntimeState = {
  closedStreams: Set<NodeJS.WriteStream>;
  documentWritten: boolean;
  jsonRuns: number;
  outputGuarded: boolean;
  restoreStdout: (() => void) | undefined;
  sealed: boolean;
  stdoutClosed: boolean;
  stdoutWrite: StdoutWrite | undefined;
};

const state: RuntimeState = {
  closedStreams: new Set(),
  documentWritten: false,
  jsonRuns: 0,
  outputGuarded: false,
  restoreStdout: undefined,
  sealed: false,
  stdoutClosed: false,
  stdoutWrite: undefined,
};

export function hasTerminal(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

export function canPrompt(ctx?: { readonly json: boolean }): boolean {
  return hasTerminal() && !jsonMode.active && ctx?.json !== true;
}

export function isJsonMode(): boolean {
  return jsonMode.active;
}

export function formatJson(value: unknown): string {
  const text: string | undefined = JSON.stringify(value ?? null, null, JSON_INDENT);
  if (text === undefined) throw new TypeError("JSON cannot represent the value");
  return `${text}\n`;
}

export function documentWritten(): boolean {
  return state.documentWritten;
}

export function sealOutput(): void {
  state.sealed = true;
}

export function writeStdout(text: string): void {
  state.documentWritten = true;
  if (state.sealed || state.stdoutClosed) return;
  const write = state.stdoutWrite ?? process.stdout.write;
  try {
    write.call(process.stdout, text);
  } catch (error) {
    if (!isReaderGone(error, process.stdout)) throw error;
    state.stdoutClosed = true;
  }
}

export function guardOutput(): void {
  if (state.outputGuarded) return;
  state.outputGuarded = true;

  process.stdout.write = endWithReader(process.stdout.write, true) as StdoutWrite;
  console.write = endWithReader(console.write, 0);
  process.stdout.on("error", (error) => {
    if (!isReaderGone(error, process.stdout)) throw error;
    state.stdoutClosed = true;
  });
  process.stderr.on("error", (error) => {
    if (!isReaderGone(error, process.stderr)) throw error;
  });
  for (const stream of [process.stdout, process.stderr]) stream.once("close", () => state.closedStreams.add(stream));
}

function endWithReader<TInput extends unknown[], TResult>(
  write: (...input: TInput) => TResult,
  ended: TResult,
): (...input: TInput) => TResult {
  const drop = (input: TInput): TResult => {
    const callback = input.at(-1);
    if (typeof callback === "function") queueMicrotask(() => callback());
    return ended;
  };
  return function guardedWrite(this: unknown, ...input: TInput): TResult {
    if (state.stdoutClosed) return drop(input);
    try {
      return write.apply(this, input);
    } catch (error) {
      if (!isReaderGone(error, process.stdout)) throw error;
      state.stdoutClosed = true;
      return drop(input);
    }
  };
}

function isReaderGone(error: unknown, stream: NodeJS.WriteStream): boolean {
  if (!(error instanceof Error)) return false;
  const code: unknown = Reflect.get(error, "code");
  return code === BROKEN_PIPE || (code === LOST_TERMINAL && stream.isTTY === true);
}

export function stderrOutput(): Writable {
  const colour = supportsColour(process.stderr);
  return new Writable({
    decodeStrings: false,
    write(chunk: string, _encoding, callback) {
      process.stderr.write(colour ? chunk : stripVTControlCharacters(chunk));
      callback();
    },
  });
}

export async function withJsonMode<T>(json: boolean, run: () => Promise<T>): Promise<T> {
  if (!json) return run();

  state.jsonRuns += 1;
  state.restoreStdout ??= redirectStdoutToStderr();
  jsonMode.active = true;
  try {
    return await run();
  } finally {
    state.jsonRuns -= 1;
    jsonMode.active = state.jsonRuns > 0;
    if (!jsonMode.active && !state.outputGuarded) {
      state.restoreStdout?.();
      state.restoreStdout = undefined;
    }
  }
}

export function releaseStdout(): void {
  if (state.jsonRuns > 0) return;
  state.restoreStdout?.();
  state.restoreStdout = undefined;
}

export async function finishOutput(limitMs?: number): Promise<void> {
  const finished = Promise.all([state.stdoutClosed ? undefined : finish(process.stdout), finish(process.stderr)]);
  await (limitMs === undefined ? finished : Promise.race([finished, Bun.sleep(limitMs)]));
}

function finish(stream: NodeJS.WriteStream): Promise<void> {
  if (stream.writableFinished || state.closedStreams.has(stream)) return Promise.resolve();

  return new Promise((resolve) => {
    stream.once("close", resolve);
    stream.once("finish", resolve);
    stream.once("error", () => resolve());
    stream.end(() => resolve());
  });
}

function redirectStdoutToStderr(): () => void {
  const write = process.stdout.write;
  const stderrConsole = new Console({ stderr: process.stderr, stdout: process.stderr });
  const saved = Object.fromEntries(REDIRECTED_CONSOLE_METHODS.map((method) => [method, console[method]]));
  const redirected = Object.fromEntries(
    STDERR_CONSOLE_METHODS.map((method) => [method, stderrConsole[method].bind(stderrConsole)]),
  );

  state.stdoutWrite = write;
  process.stdout.write = process.stderr.write.bind(process.stderr);
  Object.assign(console, redirected, { trace: traceTo(stderrConsole), write: writeToStderr });

  return () => {
    process.stdout.write = write;
    Object.assign(console, saved);
    state.stdoutWrite = undefined;
  };
}

function traceTo(target: Console): (...data: unknown[]) => void {
  const trace = (...data: unknown[]): void => {
    const frames: { stack?: string } = {};
    Error.captureStackTrace(frames, trace);
    const stack = frames.stack?.split("\n").slice(TRACE_HEADER_LINES) ?? [];
    target.error([`Trace: ${format(...data)}`, ...stack].join("\n"));
  };
  return trace;
}

function writeToStderr(...data: ConsoleWriteChunk[]): number {
  const bytes = Buffer.concat(data.map(toBytes));
  process.stderr.write(bytes);
  return bytes.byteLength;
}

function toBytes(chunk: ConsoleWriteChunk): Uint8Array {
  if (typeof chunk === "string") return Buffer.from(chunk);
  return ArrayBuffer.isView(chunk)
    ? new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength)
    : new Uint8Array(chunk);
}
