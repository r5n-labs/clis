import type { Readable } from "node:stream";
import { isatty } from "node:tty";

const CTRL_D = "\x04";
const LOST_TERMINAL = "EIO";

type Key = { sequence?: string };
type TerminalInput = Readable & { fd?: number; isTTY?: boolean };

export type InputOptions = { input?: Readable; signal?: AbortSignal };

export type EndOfInputOptions = InputOptions & { edits: boolean };

export function hasEnded(input: Readable = process.stdin): boolean {
  return input.readableEnded || input.destroyed;
}

export async function untilEndOfInput<T>(
  { edits, input = process.stdin, signal }: EndOfInputOptions,
  prompt: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const end = (): void => controller.abort();
  const onKeypress = (_character: string | undefined, key: Key): void => {
    if (key.sequence === CTRL_D && (!edits || input.isPaused())) end();
  };

  const restore = ignoreLostTerminal(input);
  try {
    const answer = prompt(signal ? AbortSignal.any([controller.signal, signal]) : controller.signal);
    input.on("keypress", onKeypress);
    input.once("end", end);
    input.once("close", end);
    return await answer;
  } finally {
    input.off("keypress", onKeypress);
    input.off("end", end);
    input.off("close", end);
    restore();
  }
}

function ignoreLostTerminal(input: TerminalInput): () => void {
  const { emit } = input;
  input.emit = (event: string | symbol, ...values: unknown[]): boolean =>
    event === "error" && isLostTerminal(input, values[0]) ? true : emit.call(input, event, ...values);
  return () => {
    input.emit = emit;
  };
}

function isLostTerminal({ fd, isTTY }: TerminalInput, error: unknown): boolean {
  if (isTTY !== true || fd === undefined) return false;
  return (error instanceof Error && Reflect.get(error, "code") === LOST_TERMINAL) || !isatty(fd);
}
