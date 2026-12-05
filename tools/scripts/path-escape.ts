import { isAbsolute, sep } from "node:path";

export function isEscapingPath(path: string): boolean {
  return path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path);
}
