import { compareStrings } from "./compare";

const JSON_INDENT = 2;

export function stableStringify(value: unknown): string {
  return `${JSON.stringify(value, sortKeys, JSON_INDENT)}\n`;
}

export function stableLine(value: unknown): string {
  return `${JSON.stringify(value, sortKeys)}\n`;
}

function sortKeys(_key: string, value: unknown): unknown {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([left], [right]) => compareStrings(left, right)));
}
