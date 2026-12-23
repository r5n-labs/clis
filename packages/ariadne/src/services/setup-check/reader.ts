import { existsSync, readFileSync, statSync } from "node:fs";
import { errorMessage } from "@r5n/cli-core";
import { SUGGEST_MAX_FILE_BYTES } from "../read-caps";

export type Unreadable = { file: string; reason: string };
export type SetupReader = {
  text(path: string): string | null;
  checked<T>(path: string, read: (text: string | null) => T): T;
  unreadable: Unreadable[];
};

export const SETUP_READ_BUDGET = 16;

export class SetupUnreadable extends Error {}

export function setupReader(budget = SETUP_READ_BUDGET): SetupReader {
  const cache = new Map<string, string | null>();
  const unreadable: Unreadable[] = [];
  let reads = 0;
  const fail = (file: string, reason: string): never => {
    if (!unreadable.some((entry) => entry.file === file)) unreadable.push({ file, reason });
    throw new SetupUnreadable(`${file} ${reason}`);
  };
  const text = (path: string): string | null => {
    const known = cache.get(path);
    if (known !== undefined) return known;
    if (!existsSync(path)) {
      cache.set(path, null);
      return null;
    }
    const size = attempt(() => (statSync(path).isFile() ? statSync(path).size : null));
    if (size instanceof Error) return fail(path, `cannot be read: ${errorMessage(size)}`);
    if (size === null) return fail(path, "is not a regular file");
    if (size > SUGGEST_MAX_FILE_BYTES) return fail(path, `is larger than ${SUGGEST_MAX_FILE_BYTES} bytes`);
    if (reads >= budget) return fail(path, `is past the ${budget} files that the setup check reads`);
    reads += 1;
    const read = attempt(() => readFileSync(path, "utf8"));
    if (read instanceof Error) return fail(path, `cannot be read: ${errorMessage(read)}`);
    cache.set(path, read);
    return read;
  };
  const checked = <T>(path: string, read: (text: string | null) => T): T => {
    const found = text(path);
    try {
      return read(found);
    } catch (error) {
      return fail(path, `cannot be read: ${errorMessage(error)}`);
    }
  };
  return { checked, text, unreadable };
}

function attempt<T>(read: () => T): T | Error {
  try {
    return read();
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}
