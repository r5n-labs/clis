import fs from "node:fs";
import path from "node:path";

const PARENT_DIRECTORY = "..";
const MAX_LINKS = 40;

export function followLinks(file: string): string {
  const { root } = path.parse(path.resolve(file));
  const pending = segments(path.resolve(file));
  let resolved = root;
  let links = 0;

  for (let name = pending.shift(); name !== undefined; name = pending.shift()) {
    if (name === PARENT_DIRECTORY) {
      resolved = path.dirname(fs.realpathSync(resolved));
      continue;
    }
    const next = path.join(resolved, name);
    if (!fs.lstatSync(next, { throwIfNoEntry: false })?.isSymbolicLink()) {
      resolved = next;
      continue;
    }
    links += 1;
    if (links > MAX_LINKS) throw new Error(`too many symbolic links in ${file}`);
    const target = fs.readlinkSync(next);
    if (path.isAbsolute(target)) resolved = root;
    pending.unshift(...segments(target));
  }
  return resolved;
}

function segments(file: string): string[] {
  return file.split(path.sep).filter((name) => name !== "" && name !== ".");
}
