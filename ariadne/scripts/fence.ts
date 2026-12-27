import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { dirname, resolve } from "node:path";
import { requireInside } from "./own-home";

type Change = (...args: unknown[]) => unknown;
type Reach = "entry" | "place";
type Reached = readonly (readonly [argument: number, reach: Reach])[];

const PLACE: Reached = [[0, "place"]];
const ENTRY: Reached = [[0, "entry"]];
const COPIED: Reached = [[1, "place"]];
const BOTH_ENTRIES: Reached = [
  [0, "entry"],
  [1, "entry"],
];

const CHANGES: Readonly<Record<string, Reached>> = {
  appendFile: PLACE,
  chmod: PLACE,
  chown: PLACE,
  copyFile: COPIED,
  cp: COPIED,
  lchown: ENTRY,
  link: BOTH_ENTRIES,
  lutimes: ENTRY,
  mkdir: PLACE,
  mkdtemp: PLACE,
  open: PLACE,
  rename: BOTH_ENTRIES,
  rm: ENTRY,
  rmdir: ENTRY,
  symlink: [[1, "entry"]],
  truncate: PLACE,
  unlink: ENTRY,
  utimes: PLACE,
  writeFile: PLACE,
};

const READS: readonly unknown[] = [undefined, "r", "rs", fs.constants.O_RDONLY];

const textOf = (path: unknown): string | null =>
  typeof path === "string" || path instanceof URL || path instanceof Uint8Array ? String(path) : null;

export function fenceFiles(root: string): () => void {
  const refused: string[] = [];
  const check = (name: string, reached: Reached, args: readonly unknown[]): void => {
    if (name === "open" && READS.includes(args[1])) return;
    for (const [argument, reach] of reached) {
      const path = textOf(args[argument]);
      if (path === null) continue;
      const absolute = resolve(path);
      try {
        if (path.split("/").includes(".."))
          throw new Error(`A query must not reach ${path}: behind a link, .. leads out`);
        requireInside(root, reach === "entry" ? dirname(absolute) : absolute);
      } catch (error) {
        refused.push(`${name} ${path}`);
        throw error;
      }
    }
  };
  const fence = (from: object, key: string, name: string, reached: Reached): void => {
    const change: unknown = Reflect.get(from, key);
    if (typeof change !== "function") return;
    const value: Change = (...args) => {
      check(name, reached, args);
      return Reflect.apply(change, from, args);
    };
    Object.defineProperty(from, key, { configurable: true, enumerable: true, value, writable: true });
  };
  for (const [name, reached] of Object.entries(CHANGES)) {
    fence(fs, `${name}Sync`, name, reached);
    fence(fs, name, name, reached);
    fence(fs.promises, name, name, reached);
  }
  fence(fs, "createWriteStream", "createWriteStream", PLACE);
  syncBuiltinESMExports();
  return () => {
    if (refused.length > 0) throw new Error(`A query must not change anything outside ${root}: ${refused.join(", ")}`);
  };
}
