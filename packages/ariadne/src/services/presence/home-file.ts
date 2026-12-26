import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ValidationError } from "../../domain/validate";
import { homeDirectory } from "./account-home";

export type HomeFileRead<T> =
  { status: "absent" } | { status: "valid"; value: T } | { status: "invalid"; reason: string };

export const USER_STATE = ".ari";
const MISSING = "ENOENT";

export function userStateDirectory(): string {
  return join(homeDirectory(), USER_STATE);
}

export function readHomeFile<T>(path: string, name: string, parse: (value: unknown) => T): HomeFileRead<T> {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return { status: "absent" };
    return { reason: `${path} cannot be read: ${String(error)}`, status: "invalid" };
  }
  try {
    return { status: "valid", value: parse(JSON.parse(text)) };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof SyntaxError) {
      return { reason: `${path} is not a valid ${name}: ${error.message}`, status: "invalid" };
    }
    throw error;
  }
}

export function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === MISSING;
}
