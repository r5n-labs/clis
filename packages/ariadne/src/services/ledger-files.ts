import { existsSync, readdirSync } from "node:fs";
import { compareStrings } from "../domain/compare";

export const ENTRY_EXTENSION = ".json";

const ID_PATTERN = /^(\d{8}T\d{9}Z)(?:-(\d+))?$/;
const NON_TIMESTAMP_CHARACTERS = /[^0-9TZ]/g;
const DECIMAL_RADIX = 10;
const FIRST_SUFFIX = 1;

export function isTimestampId(id: string): boolean {
  return ID_PATTERN.test(id);
}

export function nextTimestampId(at: string, taken: (id: string) => boolean): string {
  const base = at.replace(NON_TIMESTAMP_CHARACTERS, "");
  let suffix = FIRST_SUFFIX;
  while (taken(withSuffix(base, suffix))) suffix++;
  return withSuffix(base, suffix);
}

export function nextTimestampIdAfter(at: string, newest: string | undefined, taken: (id: string) => boolean): string {
  const stamp = at.replace(NON_TIMESTAMP_CHARACTERS, "");
  if (newest === undefined || compareTimestampIds(stamp, newest) > 0) return nextTimestampId(stamp, taken);
  const [base = stamp] = idParts(newest);
  return nextTimestampId(base, (candidate) => compareTimestampIds(candidate, newest) <= 0 || taken(candidate));
}

export function timestampedFiles(directory: string): string[] {
  if (!existsSync(directory)) return [];
  return readdirSync(directory).filter(
    (name) => name.endsWith(ENTRY_EXTENSION) && isTimestampId(name.slice(0, -ENTRY_EXTENSION.length)),
  );
}

export function compareTimestampIds(left: string, right: string): number {
  const [leftBase = "", leftSuffix = `${FIRST_SUFFIX}`] = idParts(left);
  const [rightBase = "", rightSuffix = `${FIRST_SUFFIX}`] = idParts(right);
  return (
    compareStrings(leftBase, rightBase) ||
    Number.parseInt(leftSuffix, DECIMAL_RADIX) - Number.parseInt(rightSuffix, DECIMAL_RADIX)
  );
}

function withSuffix(base: string, suffix: number): string {
  return suffix === FIRST_SUFFIX ? base : `${base}-${suffix}`;
}

function idParts(id: string): string[] {
  return (
    ID_PATTERN.exec(id)
      ?.slice(1)
      .filter((part) => part !== undefined) ?? [id]
  );
}
