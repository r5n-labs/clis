import { args, UsageError } from "@r5n/cli-core";
import { positiveInteger } from "./schema";

export const DEFAULT_CONCURRENCY = 8;

const CONCURRENCY_ERROR = "--concurrency must be a positive whole number";

export const concurrencyArgs = args({
  concurrency: { default: DEFAULT_CONCURRENCY, description: "Runners to handle at the same time", type: "number" },
});

export function parseConcurrency(value: unknown): number {
  try {
    return positiveInteger(value);
  } catch {
    throw new UsageError(CONCURRENCY_ERROR);
  }
}

export async function mapLimit<Item, Result>(
  items: readonly Item[],
  limit: number,
  task: (item: Item, index: number) => Promise<Result>,
): Promise<Result[]> {
  const results = new Array<Result>(items.length);
  let next = 0;

  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index] as Item, index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
