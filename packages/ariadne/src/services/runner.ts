import type { CommandOutcome } from "../domain/types";

export type RunOptions = { cwd: string; timeoutSeconds: number };

const MS_PER_SECOND = 1000;
const MAX_TIMER_MS = 2_147_483_647;
const TAIL_LINES = 60;
const TAIL_MAX_BYTES = 8192;
const TAIL_WINDOW_BYTES = TAIL_MAX_BYTES * 2;
const OUTPUT_GRACE_MS = 1000;
const MERGE_STDERR_INTO_STDOUT = "exec 2>&1\n";
const UTF8_CONTINUATION_MASK = 0xc0;
const UTF8_CONTINUATION_BYTE = 0x80;
const NO_SUCH_PROCESS = "ESRCH";
const LINE_BREAK = "\n";

type Capture = { hasher: Bun.CryptoHasher; window: Uint8Array };

export async function runCommand(command: string, options: RunOptions): Promise<CommandOutcome> {
  const started = performance.now();
  const child = Bun.spawn(["sh", "-c", `${MERGE_STDERR_INTO_STDOUT}${command}`], {
    cwd: options.cwd,
    detached: true,
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const capture: Capture = { hasher: new Bun.CryptoHasher("sha256"), window: new Uint8Array() };
  const readers = [child.stdout.getReader(), child.stderr.getReader()];
  const reading = Promise.all(readers.map((reader) => drain(reader, capture)));
  const deadline = { timedOut: false };
  const timer = setTimeout(
    () => {
      deadline.timedOut = true;
      killGroup(child.pid);
    },
    Math.min(options.timeoutSeconds * MS_PER_SECOND, MAX_TIMER_MS),
  );

  await child.exited;
  clearTimeout(timer);
  const settled = await settlesWithin(reading, OUTPUT_GRACE_MS);
  killGroup(child.pid);
  if (!settled) await Promise.all(readers.map((reader) => reader.cancel()));

  return {
    command,
    durationMs: Math.round(performance.now() - started),
    exitCode: child.exitCode,
    outputSha256: capture.hasher.digest("hex"),
    outputTail: outputTail(capture.window),
    timedOut: deadline.timedOut,
  };
}

export function commandPassed(outcome: CommandOutcome): boolean {
  return outcome.exitCode === 0 && !outcome.timedOut;
}

export function commandFailed(outcome: CommandOutcome): boolean {
  return outcome.exitCode !== null && outcome.exitCode !== 0 && !outcome.timedOut;
}

async function drain(reader: ReadableStreamDefaultReader<Uint8Array>, capture: Capture): Promise<void> {
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    capture.hasher.update(value);
    capture.window = lastBytes(concatBytes(capture.window, value), TAIL_WINDOW_BYTES);
  }
}

async function settlesWithin(work: Promise<unknown>, milliseconds: number): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), milliseconds);
  });
  const settled = await Promise.race([work.then(() => true), expired]);
  clearTimeout(timer);
  return settled;
}

function killGroup(pid: number): void {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== NO_SUCH_PROCESS) throw error;
  }
}

function outputTail(window: Uint8Array): string {
  const text = new TextDecoder().decode(fromCharacterBoundary(window));
  const lines = text.split(LINE_BREAK);
  if (lines.at(-1) === "") lines.pop();
  const tail = new TextEncoder().encode(lines.slice(-TAIL_LINES).join(LINE_BREAK));
  return new TextDecoder().decode(fromCharacterBoundary(lastBytes(tail, TAIL_MAX_BYTES)));
}

function fromCharacterBoundary(bytes: Uint8Array): Uint8Array {
  let start = 0;
  while (start < bytes.length && ((bytes[start] ?? 0) & UTF8_CONTINUATION_MASK) === UTF8_CONTINUATION_BYTE) start++;
  return bytes.subarray(start);
}

function lastBytes(bytes: Uint8Array, limit: number): Uint8Array {
  return bytes.length <= limit ? bytes : bytes.subarray(bytes.length - limit);
}

function concatBytes(left: Uint8Array, right: Uint8Array): Uint8Array {
  const joined = new Uint8Array(left.length + right.length);
  joined.set(left);
  joined.set(right, left.length);
  return joined;
}
