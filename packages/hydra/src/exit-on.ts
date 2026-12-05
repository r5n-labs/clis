import { Exit } from "@r5n/cli-core";

type ErrorType<E extends Error> = abstract new (...args: never[]) => E;

type Hint<E extends Error> = string | undefined | ((error: E) => string);

function exitFor<E extends Error>(error: unknown, type: ErrorType<E>, hint: Hint<E>): unknown {
  if (!(error instanceof type)) return error;
  return new Exit(error.message, typeof hint === "function" ? hint(error) : hint);
}

export function exitOn<E extends Error, T>(type: ErrorType<E>, hint: Hint<E>, run: () => T): T {
  try {
    return run();
  } catch (error) {
    throw exitFor(error, type, hint);
  }
}

export async function exitOnAsync<E extends Error, T>(
  type: ErrorType<E>,
  hint: Hint<E>,
  run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw exitFor(error, type, hint);
  }
}
