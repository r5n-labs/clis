import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { hasErrorCode } from "./errors";

function whenAbsent(error: unknown): null {
  if (hasErrorCode(error, "ENOENT")) return null;
  throw error;
}

export function readTextIfPresent(path: string): Promise<string | null> {
  return readFile(path, "utf-8").catch(whenAbsent);
}

export function readTextIfPresentSync(path: string): string | null {
  try {
    return readFileSync(path, "utf-8");
  } catch (error) {
    return whenAbsent(error);
  }
}
