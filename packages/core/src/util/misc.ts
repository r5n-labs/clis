import { closest } from "fastest-levenshtein";
import { UsageError } from "../exit";

export function unknownCommand(name: string, available: readonly string[], helpPath: string): UsageError {
  const suggestion = available.length > 0 ? closest(name, [...available]) : undefined;
  const usage = `Run "${helpPath} --help" for usage.`;
  return new UsageError(`Unknown command: ${name}`, suggestion ? `Did you mean "${suggestion}"? ${usage}` : usage);
}

export function deepMerge<T>(target: unknown, source: unknown): T {
  if (Array.isArray(source)) return [...source] as T;
  if (!isRecord(target) || !isRecord(source)) return source as T;

  return Object.fromEntries([
    ...Object.entries(target),
    ...Object.entries(source).map(([key, value]) => [
      key,
      deepMerge(Object.hasOwn(target, key) ? target[key] : undefined, value),
    ]),
  ]) as T;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
