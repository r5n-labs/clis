import { existsSync, readFileSync } from "node:fs";

export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function hasLine(path: string): boolean {
  return existsSync(path) && readFileSync(path, "utf8").endsWith("\n");
}
