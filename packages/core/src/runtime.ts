import { Console } from "node:console";
import { Writable } from "node:stream";
import { format, stripVTControlCharacters } from "node:util";
import { supportsColour } from "./util/color";

type StdoutWrite = typeof process.stdout.write;
type ConsoleWriteChunk = Parameters<typeof console.write>[number];

const FINISH_TIMEOUT_MS = 2_000;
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

const state: { json: boolean; stdoutClosed: boolean; stdoutGuarded: boolean; stdoutWrite: StdoutWrite | undefined } = {
  json: false,
  stdoutClosed: false,
  stdoutGuarded: false,
  stdoutWrite: undefined,
};

export function hasTerminal(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

export function canPrompt(ctx?: { readonly json: boolean }): boolean {
  return hasTerminal() && !state.json && ctx?.json !== true;
}

export function isJsonMode(): boolean {
  return state.json;
}

export function formatJson(value: unknown): string {
  return `${JSON.stringify(value ?? null, null, JSON_INDENT)}\n`;
}

export function writeStdout(text: string): void {
  if (state.stdoutClosed) return;
  const write = state.stdoutWrite ?? process.stdout.write;
  try {
    write.call(process.stdout, text);
  } catch (error) {
    if (!isBrokenPipe(error)) throw error;
    state.stdoutClosed = true;
  }
}

export function guardStdout(): void {
  if (state.stdoutGuarded) return;
  state.stdoutGuarded = true;

  process.stdout.write = endOnBrokenPipe(process.stdout.write, true) as StdoutWrite;
  console.write = endOnBrokenPipe(console.write, 0);
  process.stdout.on("error", (error) => {
    if (!isBrokenPipe(error)) throw error;
    state.stdoutClosed = true;
  });
}

function endOnBrokenPipe<TInput extends unknown[], TResult>(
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
      if (!isBrokenPipe(error)) throw error;
      state.stdoutClosed = true;
      return drop(input);
    }
  };
}

function isBrokenPipe(error: unknown): boolean {
  return error instanceof Error && Reflect.get(error, "code") === BROKEN_PIPE;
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

  const restore = redirectStdoutToStderr();
  state.json = true;
  try {
    return await run();
  } finally {
    state.json = false;
    restore();
  }
}

export async function finishOutput(): Promise<void> {
  await Promise.all([state.stdoutClosed ? undefined : finish(process.stdout), finish(process.stderr)]);
}

function finish(stream: NodeJS.WriteStream): Promise<void> {
  return new Promise((resolve) => {
    const timeout = setTimeout(resolve, FINISH_TIMEOUT_MS);
    stream.end(() => {
      clearTimeout(timeout);
      resolve();
    });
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
