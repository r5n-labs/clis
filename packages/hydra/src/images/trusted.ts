import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export const RECORD_SUFFIX = ".json";

const WRITABLE_BY_OTHERS = 0o022;

type RecordFile = { name: string; path: string; text: string };

export function readTrustedRecords<T>(directory: string, parse: (file: RecordFile) => T | undefined): T[] {
  if (!existsSync(directory) || !trusted(directory, "directory")) return [];
  return readdirSync(directory)
    .filter((name) => name.endsWith(RECORD_SUFFIX))
    .flatMap((name) => {
      const path = join(directory, name);
      if (!trusted(path, "file")) return [];
      try {
        const record = parse({ name: name.slice(0, -RECORD_SUFFIX.length), path, text: readFileSync(path, "utf8") });
        return record === undefined ? [] : [record];
      } catch {
        return [];
      }
    });
}

function trusted(path: string, kind: "directory" | "file"): boolean {
  const stats = lstatSync(path);
  const isKind = kind === "directory" ? stats.isDirectory() : stats.isFile();
  return isKind && stats.uid === process.getuid?.() && (stats.mode & WRITABLE_BY_OTHERS) === 0;
}
