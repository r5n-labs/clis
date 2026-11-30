import { Exit } from "../exit";

const MAX_ERROR_CAUSE_DEPTH = 4;

export type ErrorCause = { message: string; hint?: string };

export function collectCauses(error: Error, depth = 0): ErrorCause[] {
  if (depth >= MAX_ERROR_CAUSE_DEPTH) return [];

  const members: unknown[] = error instanceof AggregateError ? error.errors : [];
  const nested = [...members, ...(error.cause !== undefined ? [error.cause] : [])];

  return nested.flatMap((item) => [
    {
      hint: item instanceof Exit ? item.hint : undefined,
      message: item instanceof Error ? item.message : String(item),
    },
    ...(item instanceof Error ? collectCauses(item, depth + 1) : []),
  ]);
}
