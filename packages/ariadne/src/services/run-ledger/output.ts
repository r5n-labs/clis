import { closeSync, openSync, writeSync } from "node:fs";
import { errorMessage } from "@r5n/cli-core";
import { signalGroup } from "../process-group";
import { settlesWithin } from "../runner";
import { PRIVATE_FILE_MODE } from "./turns";
import type { Usage, UsageParser } from "./usage";

export type StdoutRoute = "stdout" | "stderr" | "capture" | "log";
export type ProcessExitFields = {
  pid: number | null;
  pgid: number | null;
  start: string | null;
  durationMs: number;
  exitCode: number | null;
  signal: string | null;
  timedOut: boolean;
  truncated: boolean;
  outputBytes: number;
  usage: Usage | null;
  error: string | null;
};
export type RecordedProcess = { log: LogWriter; parser: UsageParser | null; exit: (fields: ProcessExitFields) => void };
export type ProcessRecorder = { launch: () => RecordedProcess };
export type PumpRequest = { log: LogWriter; parser: UsageParser | null; route: StdoutRoute; maxCaptureBytes: number };
export type Drained = { truncated: boolean; outputBytes: number; stdout: string; overflowed: boolean };
export type OutputPump = { drain: () => Promise<Drained>; close: () => void };

export type LogWriter = {
  write: (chunk: Uint8Array) => void;
  note: (line: string) => void;
  close: () => void;
  cut: () => boolean;
};
type Reader = ReadableStreamDefaultReader<Uint8Array>;

export const OUTPUT_DRAIN_MS = 5000;
export const LOG_MAX_BYTES = 64 * 1024 * 1024;
export const DRAIN_NOTE = `[ari] stopped reading output ${OUTPUT_DRAIN_MS} ms after the agent's process group ended; a process outside the group still holds it open`;
export const CUT_NOTE = "[ari] log cut at 64 MiB";

const NEWLINE_BYTE = 10;
const EXCLUSIVE_FLAGS = "wx";
const APPEND_FLAGS = "a";

export function startFailed(error: unknown): ProcessExitFields {
  return {
    durationMs: 0,
    error: errorMessage(error),
    exitCode: null,
    outputBytes: 0,
    pgid: null,
    pid: null,
    signal: null,
    start: null,
    timedOut: false,
    truncated: false,
    usage: null,
  };
}

export function openLog(path: string): LogWriter {
  return logWriter(openSync(path, EXCLUSIVE_FLAGS, PRIVATE_FILE_MODE));
}

export function appendLog(path: string): LogWriter {
  return logWriter(openSync(path, APPEND_FLAGS, PRIVATE_FILE_MODE));
}

function logWriter(descriptor: number): LogWriter {
  const state = { closed: false, cut: false, endsWithNewline: true, written: 0 };
  const raw = (bytes: Uint8Array): void => {
    if (bytes.length === 0) return;
    try {
      writeSync(descriptor, bytes);
    } catch {
      state.cut = true;
      return;
    }
    state.written += bytes.length;
    state.endsWithNewline = bytes[bytes.length - 1] === NEWLINE_BYTE;
  };
  const note = (line: string): void => {
    if (state.closed) return;
    raw(new TextEncoder().encode(`${state.endsWithNewline ? "" : "\n"}${line}\n`));
  };
  return {
    close: () => {
      if (state.closed) return;
      state.closed = true;
      closeSync(descriptor);
    },
    cut: () => state.cut,
    note,
    write: (chunk) => {
      if (state.closed || state.cut) return;
      const room = LOG_MAX_BYTES - state.written;
      if (chunk.length <= room) return raw(chunk);
      raw(chunk.subarray(0, Math.max(0, room)));
      state.cut = true;
      note(CUT_NOTE);
    },
  };
}

export function startPump(child: Bun.Subprocess, request: PumpRequest): OutputPump {
  const { log } = request;
  const state = { bytes: 0, captured: [] as Uint8Array[], capturedBytes: 0, overflowed: false };
  const stdoutReader = readerOf(child.stdout);
  const stderrReader = readerOf(child.stderr);
  const onStdout = (chunk: Uint8Array): void => {
    state.bytes += chunk.length;
    log.write(chunk);
    request.parser?.feed(chunk);
    if (request.route === "stdout") process.stdout.write(chunk);
    if (request.route === "stderr") process.stderr.write(chunk);
    if (request.route !== "capture" || state.overflowed) return;
    if (state.capturedBytes + chunk.length > request.maxCaptureBytes) {
      state.overflowed = true;
      signalGroup(child.pid, "SIGKILL");
      return;
    }
    state.captured.push(chunk.slice());
    state.capturedBytes += chunk.length;
  };
  const onStderr = (chunk: Uint8Array): void => {
    state.bytes += chunk.length;
    log.write(chunk);
    if (request.route !== "log") process.stderr.write(chunk);
  };
  const done = Promise.all([pump(stdoutReader, onStdout), pump(stderrReader, onStderr)]);
  return {
    close: log.close,
    drain: async () => {
      const ended = await settlesWithin(done, OUTPUT_DRAIN_MS);
      if (!ended) {
        await Promise.all([cancel(stdoutReader), cancel(stderrReader)]);
        log.note(DRAIN_NOTE);
      }
      return {
        outputBytes: state.bytes,
        overflowed: state.overflowed,
        stdout: new TextDecoder().decode(Buffer.concat(state.captured)),
        truncated: !ended || log.cut(),
      };
    },
  };
}

function readerOf(stream: unknown): Reader | null {
  return stream instanceof ReadableStream ? (stream.getReader() as Reader) : null;
}

async function pump(reader: Reader | null, onChunk: (chunk: Uint8Array) => void): Promise<void> {
  if (reader === null) return;
  for (;;) {
    const next = await reader
      .read()
      .catch((): ReadableStreamReadDoneResult<Uint8Array> => ({ done: true, value: undefined }));
    if (next.done) return;
    onChunk(next.value);
  }
}

async function cancel(reader: Reader | null): Promise<void> {
  if (reader === null) return;
  try {
    await reader.cancel();
  } catch {
    return;
  }
}
