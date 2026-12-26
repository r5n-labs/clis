import { realpathSync } from "node:fs";
import { homedir } from "node:os";

type Lookup = { command: string[]; field: number };

const MACOS = "darwin";
const MACOS_LOOKUP: Lookup = { command: ["/usr/bin/id", "-P"], field: 8 };
const GETENT = "/usr/bin/getent";
const PASSWD_HOME_FIELD = 5;
const FIELD_SEPARATOR = ":";
const NOT_FOUND = "ENOENT";

export function accountHome(): string | null {
  const { command, field } = process.platform === MACOS ? MACOS_LOOKUP : passwdLookup();
  const entry = entryFrom(command);
  const home = entry?.trim().split(FIELD_SEPARATOR)[field] ?? "";
  return home === "" ? null : home;
}

export function homeDirectory(): string {
  const home = process.env.HOME;
  return home === undefined || home === "" ? homedir() : home;
}

export function sameDirectory(left: string, right: string): boolean {
  return left === right || realPath(left) === realPath(right);
}

function passwdLookup(): Lookup {
  return { command: [GETENT, "passwd", String(process.getuid?.() ?? "")], field: PASSWD_HOME_FIELD };
}

function entryFrom(command: string[]): string | null {
  try {
    const { exitCode, stdout } = Bun.spawnSync(command, { env: {}, stderr: "ignore", stdin: "ignore" });
    return exitCode === 0 ? stdout.toString() : null;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === NOT_FOUND) return null;
    throw error;
  }
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
