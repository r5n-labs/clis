import { inspect } from "node:util";
import { Exit } from "../exit";

const MAX_ERROR_CAUSE_DEPTH = 4;

export type ErrorCause = { message: string; hint?: string };

export function collectCauses(error: Error, ancestors: readonly unknown[] = []): ErrorCause[] {
  if (ancestors.length >= MAX_ERROR_CAUSE_DEPTH) return [];

  const members: unknown[] = error instanceof AggregateError ? error.errors : [];
  const path = [...ancestors, error];
  const nested = [...members, ...(error.cause !== undefined ? [error.cause] : [])].filter(
    (item) => !path.includes(item),
  );

  return nested.flatMap((item) => [
    { hint: failureHint(item), message: failureMessage(item) },
    ...(item instanceof Error ? collectCauses(item, path) : []),
  ]);
}

export function failureMessage(failure: unknown): string {
  return textOf(failure instanceof Error ? failure.message || failure.name : failure);
}

export function failureHint(failure: unknown): string | undefined {
  return failure instanceof Exit && failure.hint !== undefined ? textOf(failure.hint) : undefined;
}

export function textOf(value: unknown): string {
  return typeof value === "string" ? value : inspect(value, { breakLength: Number.POSITIVE_INFINITY });
}
