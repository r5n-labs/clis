import type { Readable } from "node:stream";

const CTRL_D = "\x04";

type Key = { sequence?: string };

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

  const answer = prompt(signal ? AbortSignal.any([controller.signal, signal]) : controller.signal);
  input.on("keypress", onKeypress);
  input.once("end", end);
  input.once("close", end);
  try {
    return await answer;
  } finally {
    input.off("keypress", onKeypress);
    input.off("end", end);
    input.off("close", end);
  }
}
