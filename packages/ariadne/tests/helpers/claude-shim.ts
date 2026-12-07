import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestRepo } from "./git-repo";

export type ClaudeShim = {
  directory: string;
  record: string;
  ran: () => boolean;
  argv: () => string[];
  cwd: () => string;
  names: () => string[];
  path: () => string;
  reset: () => void;
};
export type ShimOptions = { script?: string; shebang?: string; name?: string; directory?: string; record?: string };

const EXECUTABLE_MODE = 0o755;
const SYSTEM_PATH = ["/usr/bin", "/bin"];
const BLANKED = [
  "CLAUDE_CONFIG_DIR",
  "CLAUDE_CODE_SIMPLE",
  "CLAUDE_CODE_SAFE_MODE",
  "CLAUDE_CODE_RESTRICTED",
  "CLAUDECODE",
];

export function installClaudeShim(repo: TestRepo, options: ShimOptions = {}): ClaudeShim {
  const name = options.name ?? "claude";
  const directory = options.directory ?? join(repo.parent, `${name}-bin`);
  const record = options.record ?? join(repo.parent, `${name}-record`);
  mkdirSync(directory, { recursive: true });
  mkdirSync(record, { recursive: true });
  const body = [
    options.shebang ?? "#!/bin/sh",
    `record="${record}"`,
    'for argument in "$@"; do printf \'%s\\n\' "$argument"; done > "$record/argv"',
    'pwd -P > "$record/cwd"',
    "env | sed -n 's/^\\([A-Za-z_][A-Za-z0-9_]*\\)=.*/\\1/p' | sort > \"$record/names\"",
    'printf \'%s\' "$PATH" > "$record/path"',
    ': > "$record/ran"',
    options.script ?? "exit 0",
    "",
  ].join("\n");
  const file = join(directory, name);
  writeFileSync(file, body);
  chmodSync(file, EXECUTABLE_MODE);
  const read = (entry: string): string => readFileSync(join(record, entry), "utf8");
  return {
    argv: () => read("argv").split("\n").slice(0, -1),
    cwd: () => read("cwd").trim(),
    directory,
    names: () =>
      read("names")
        .split("\n")
        .filter((line) => line.length > 0),
    path: () => read("path"),
    ran: () => existsSync(join(record, "ran")),
    record,
    reset: () => {
      rmSync(record, { force: true, recursive: true });
      mkdirSync(record, { recursive: true });
    },
  };
}

export function setupPath(repo: TestRepo, front: readonly string[] = [], withAri = true): string {
  const tools = join(repo.parent, "tools");
  if (!existsSync(tools)) {
    mkdirSync(tools);
    symlinkSync(Bun.which("git") ?? "/usr/bin/git", join(tools, "git"));
  }
  return [...front, ...(withAri ? [join(repo.parent, "bin")] : []), tools, ...SYSTEM_PATH].join(":");
}

export function setupEnvironment(
  repo: TestRepo,
  front: readonly string[],
  extra: Record<string, string> = {},
): Record<string, string> {
  const blanked = Object.fromEntries(BLANKED.map((name) => [name, ""]));
  return { ...blanked, PATH: setupPath(repo, front), ...extra };
}
