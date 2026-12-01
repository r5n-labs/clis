import type { Cast } from "banditypes";

export type Fields = Record<string, unknown>;

export function asFields(value: unknown, label: string): Fields {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) return value as Fields;
  throw new Error(`${label} must be an object`);
}

export function onlyKeys(fields: Fields, allowed: readonly string[], label: string, kind: string): void {
  const unknown = Object.keys(fields).find((key) => !allowed.includes(key));
  if (unknown) throw new Error(`${label}.${unknown} is not a setting of ${kind}`);
}

export function required<T>(value: unknown, schema: Cast<T>, label: string, expected: string): void {
  if (value === undefined) throw new Error(`${label} is missing; expected ${expected}`);
  optional(value, schema, label, expected);
}

export function optional<T>(value: unknown, schema: Cast<T>, label: string, expected: string): void {
  if (value === undefined) return;
  try {
    schema(value);
  } catch {
    throw new Error(`${label} must be ${expected}`);
  }
}
