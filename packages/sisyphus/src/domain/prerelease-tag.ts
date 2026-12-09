import { Exit } from "@r5n/cli-core";
import { fail, string } from "banditypes";

const PRERELEASE_TAG_PATTERN = /^[A-Za-z][0-9A-Za-z]*$/;
const prereleaseTagSchema = string().map((tag) => (PRERELEASE_TAG_PATTERN.test(tag) ? tag : fail()));

export const PRERELEASE_TAG_HINT = "Start with a letter and use only letters or numbers";
const INVALID_PRERELEASE_TAG = "Invalid prerelease tag";

export function isPrereleaseTag(value: string): boolean {
  return PRERELEASE_TAG_PATTERN.test(value);
}

export function requirePrereleaseTag(value: unknown): string {
  try {
    return prereleaseTagSchema(value);
  } catch {
    throw new Exit(INVALID_PRERELEASE_TAG, PRERELEASE_TAG_HINT);
  }
}
