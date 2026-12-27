import { constants, lstatSync, readdirSync, readlinkSync, realpathSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { type ChangeName, fence } from "./fence-preload";
import { requireInside } from "./own-home";

type Reach = "entry" | "place";
type Reached = readonly (readonly [argument: number, reach: Reach])[];

const PLACE: Reached = [[0, "place"]];
const ENTRY: Reached = [[0, "entry"]];
const COPIED: Reached = [[1, "place"]];
const BOTH_ENTRIES: Reached = [
  [0, "entry"],
  [1, "entry"],
];
const REACHED: Readonly<Record<ChangeName, Reached>> = {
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
const READS: readonly unknown[] = [undefined, "r", "rs", constants.O_RDONLY];
const REFUSAL = "A query must not reach";
const PRELOAD = join(import.meta.dir, "fence-preload.ts");

const textOf = (path: unknown): string | null =>
  typeof path === "string" || path instanceof URL || path instanceof Uint8Array ? String(path) : null;

function stateOf(path: string): string {
  const { ctimeNs, ino, mode, mtimeNs, size } = lstatSync(path, { bigint: true });
  return [ino, mode, size, mtimeNs, ctimeNs].join(" ");
}

function surroundings(root: string): Map<string, string> {
  const around = dirname(root);
  const found = new Map([[around, stateOf(around)]]);
  const look = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (path === root) continue;
      found.set(path, `${stateOf(path)} ${entry.isSymbolicLink() ? readlinkSync(path) : ""}`);
      if (entry.isDirectory()) look(path);
    }
  };
  look(around);
  return found;
}

function isRefused(change: () => unknown): boolean {
  try {
    change();
    return false;
  } catch (error) {
    return String(error).includes(REFUSAL);
  }
}

function requireHeld(root: string): void {
  const nowhere = join(dirname(root), `no-directory-${crypto.randomUUID()}`, "file");
  if (isRefused(() => writeFileSync(nowhere, "")) && isRefused(() => rm(nowhere).catch(() => undefined))) return;
  throw new Error(
    `The fence does not hold in Bun ${Bun.version}, so no query may start. Run it with --preload ${PRELOAD}, which replaces the functions of node:fs before anything imports them`,
  );
}

export function fenceFiles(given: string): () => void {
  const root = realpathSync(given);
  const refused: string[] = [];
  fence.check = (name, args) => {
    if (name === "open" && READS.includes(args[1])) return;
    for (const [argument, reach] of REACHED[name]) {
      const path = textOf(args[argument]);
      if (path === null) continue;
      const absolute = resolve(path);
      try {
        if (path.split("/").includes("..")) throw new Error(`${REFUSAL} ${path}: behind a link, .. leads out`);
        requireInside(root, reach === "entry" ? dirname(absolute) : absolute);
      } catch (error) {
        refused.push(`${name} ${path}`);
        throw error;
      }
    }
  };
  requireHeld(root);
  refused.length = 0;
  const before = surroundings(root);
  return () => {
    const now = surroundings(root);
    const paths = new Set([...before.keys(), ...now.keys()]);
    const changed = [...paths].filter((path) => before.get(path) !== now.get(path));
    const told = [...refused, ...changed.map((path) => `${path} is not what it was`)];
    if (told.length > 0) throw new Error(`A query must not change anything outside ${root}: ${told.join(", ")}`);
  };
}
