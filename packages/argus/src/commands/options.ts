import { UsageError } from "@r5n/cli-core";

export function validateStringOptions(values: Record<string, unknown>, keys: readonly string[]): void {
  for (const key of keys) {
    const value = values[key];
    if (value === undefined || (typeof value === "string" && value.trim())) continue;
    throw new UsageError(`--${key} needs a value`, `Use --${key}=<value>`);
  }
}

export function nonNegativeInteger(value: number, flag: string): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new UsageError(`${flag} must be a non-negative integer`);
  return value;
}

export function integerBetween(value: number, flag: string, min: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw new UsageError(`${flag} must be an integer between ${min} and ${max}`);
  return value;
}

export function positiveInteger(value: number, flag: string): number {
  if (!Number.isSafeInteger(value) || value < 1) throw new UsageError(`${flag} must be a positive integer`);
  return value;
}
