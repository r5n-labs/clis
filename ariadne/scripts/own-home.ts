import { readlinkSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

const FIXTURE_MARK = ".blood-tmp-";
const LINK_LIMIT = 40;
const USER_VARIABLES = [
  "CLAUDE_CONFIG_DIR",
  "CODEX_HOME",
  "COPILOT_HOME",
  "GEMINI_CLI_HOME",
  "GIT_CONFIG_GLOBAL",
  "XDG_CONFIG_HOME",
];

const attempt = (read: (path: string) => string, path: string): string | null => {
  try {
    return read(path);
  } catch {
    return null;
  }
};

function canonical(path: string, links = LINK_LIMIT): string {
  const real = attempt(realpathSync, path);
  if (real !== null || dirname(path) === path) return real ?? path;
  const located = join(canonical(dirname(path), links), basename(path));
  const target = links > 0 ? attempt((link) => readlinkSync(link, "utf8"), located) : null;
  return target === null ? located : canonical(resolve(dirname(located), target), links - 1);
}

export function requireInside(root: string, path: string): void {
  const whole = canonical(root);
  const place = canonical(resolve(root, path));
  if (place === whole || place.startsWith(`${whole}/`)) return;
  throw new Error(`A query must not reach ${path}, which lies outside ${root}`);
}

export function requireOwnHome(root: string, env: Record<string, string | undefined> = process.env): void {
  if (!canonical(root).includes(FIXTURE_MARK)) throw new Error(`${root} is no temporary directory of a test`);
  const given = USER_VARIABLES.map((name) => env[name] ?? "").filter((path) => path !== "");
  for (const path of [env.HOME || homedir(), env.TMPDIR || tmpdir(), ...given]) requireInside(root, path);
}
