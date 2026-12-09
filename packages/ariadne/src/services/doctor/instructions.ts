import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { errorCode } from "@r5n/cli-core";
import { importedPaths } from "../../domain/instruction-imports";
import type { HiddenInstructions } from "../install/types";

type Reading = { state: "absent" } | { state: "unsafe" } | { state: "text"; text: string };

export const AGENTS_FILE = "AGENTS.md";

const INSTRUCTION_FILES = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md"];
const USER_INSTRUCTIONS = "CLAUDE.md";
const USER_DIRECTORY = ".claude";
const CONFIG_DIRECTORY_VARIABLE = "CLAUDE_CONFIG_DIR";
const MAX_IMPORT_DEPTH = 5;
const MAX_TEXT_BYTES = 4 * 1024 * 1024;
const ABSENT_CODES: readonly (string | undefined)[] = ["ENOENT", "ENOTDIR", "ELOOP"];
const HIDDEN_CHARACTERS = /[\p{C}\p{Z}]/gu;
const ORDINARY_SPACE = " ";
const HEX_RADIX = 16;
const BASIC_DIGITS = 4;
const LAST_BASIC_CODE_POINT = 0xffff;
const IMPORT_PREFIX = "@";

export function hiddenInstructions(root: string, environment: NodeJS.ProcessEnv = process.env): HiddenInstructions[] {
  const agents = join(root, AGENTS_FILE);
  if (!existsSync(agents)) return [];
  const own = new Set(userInstructionFiles(environment).map(realPath));
  const inRoot = INSTRUCTION_FILES.map((file) => ({ container: root, path: join(root, file) }));
  const above = ancestors(dirname(root)).flatMap((directory) =>
    INSTRUCTION_FILES.map((file) => ({ container: directory, path: join(directory, file) })),
  );
  return [...inRoot, ...above]
    .filter(({ container, path }) => {
      if (!existsSync(path) || own.has(realPath(path))) return false;
      return !reaches(container, path, agents, new Set(), MAX_IMPORT_DEPTH);
    })
    .map(({ path }) => ({
      file: escapedText(inside(root, path) ?? path),
      line: `${IMPORT_PREFIX}${relative(dirname(path), agents)}`,
    }));
}

export function hiddenText(hidden: HiddenInstructions): string {
  return `${hidden.file} does not import ${AGENTS_FILE}, so Claude Code skips ${AGENTS_FILE} and ari's block in it`;
}

export function hiddenFix(hidden: HiddenInstructions): string {
  return `Add the line ${hidden.line} to ${hidden.file}`;
}

function escapedText(text: string): string {
  return text.replace(HIDDEN_CHARACTERS, (character) =>
    character === ORDINARY_SPACE ? character : escapeCharacter(character),
  );
}

function userInstructionFiles(environment: NodeJS.ProcessEnv): string[] {
  const configured = environment[CONFIG_DIRECTORY_VARIABLE];
  return [
    join(homedir(), USER_DIRECTORY, USER_INSTRUCTIONS),
    ...(configured ? [join(configured, USER_INSTRUCTIONS)] : []),
  ];
}

function reaches(container: string, file: string, target: string, seen: Set<string>, depth: number): boolean {
  const real = realPath(file);
  if (real === realPath(target)) return true;
  if (depth === 0 || seen.has(real)) return false;
  seen.add(real);
  const reading = readInside(container, file);
  if (reading.state !== "text") return false;
  return importedPaths(reading.text).some((imported) => {
    const path = resolve(dirname(file), imported);
    return existsSync(path) && reaches(container, path, target, seen, depth - 1);
  });
}

function readInside(container: string, path: string): Reading {
  try {
    const real = realpathSync(path);
    if (inside(realpathSync(container), real) === null) return { state: "unsafe" };
    const stats = statSync(real);
    if (!stats.isFile() || stats.size > MAX_TEXT_BYTES) return { state: "unsafe" };
    return { state: "text", text: readFileSync(real, "utf8") };
  } catch (error) {
    return ABSENT_CODES.includes(errorCode(error)) ? { state: "absent" } : { state: "unsafe" };
  }
}

function inside(base: string, path: string): string | null {
  const within = relative(base, path);
  return within === ".." || within.startsWith(`..${sep}`) || isAbsolute(within) ? null : within;
}

function ancestors(directory: string): string[] {
  const parent = dirname(directory);
  return parent === directory ? [directory] : [directory, ...ancestors(parent)];
}

function realPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function escapeCharacter(character: string): string {
  const code = character.codePointAt(0) ?? 0;
  const digits = code.toString(HEX_RADIX);
  return code > LAST_BASIC_CODE_POINT ? `\\u{${digits}}` : `\\u${digits.padStart(BASIC_DIGITS, "0")}`;
}
