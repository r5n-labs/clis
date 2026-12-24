import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { matchesAny } from "../../domain/glob";
import { userHome, userState } from "../integrations/user-paths";
import { AGENT_WRITABLE_ARI, ARI_DIRECTORY } from "../store";
import { canonicalPath, inside, type Project, type ProjectFinder } from "./projects";
import { braceWords } from "./shell-braces";
import { SHELL, SHELL_CODE, type ShellCommand, shellCommands } from "./shell-words";
import { CD, isDirectoryCommand, isOption, prefixAssignments, runnerOf, shellSteps, simpleWords } from "./shell-writes";

export type HomeWrite = { kind: "directory" | "file" | "removed"; path: string };

type HomeTarget = HomeWrite & { rest: readonly string[] };
type Kinded = [HomeWrite["kind"], readonly string[]];

const ANY_FILE = "x";
const NESTING_LIMIT = 8;
const EVAL = "eval";
const END_OF_OPTIONS = "--";
const SEQUENTIAL = new Set(["", "&&", ";", "\n"]);
const HOME_WORD = /^HOME=/;
const ASSIGNERS = new Set(["declare", "env", "export", "local", "readonly", "typeset"]);
const TILDE = /(^|[\s;&|()<>'"`=])~(?=\/|$|[\s;&|()<>'"`])/g;
const HOME_VARIABLE = /\$(?:HOME\b|\{HOME\})/g;
const HOME_MARK = "/.ari-hook-home";
const ANY_BRACE = "\uE000";
const BRACE_GROUP = /(?<!\$)\{[^{}]*\}/g;
const CHOICE = /(?<!\$)\{[^{}]*(?:,|\.\.)[^{}]*\}/;
const DYNAMIC = /[*?[$\uE000]/;
const VARIABLE = "$";
const DOT = ".";
const NEGATED_CLASS = /^!/;
const BACKSLASH = /\\/g;
const SPECIAL = /[.+^$()|\\/{}]/g;
const WILDCARD = /\[[^\]]+\]|[*?\uE000]/g;
const SUBSTITUTION_START = "$(";
const BACKTICK = "`";
const TARGET_DIRECTORY = /^(?:-[a-zA-Z]*t$|--target-directory$)/;
const TARGET_DIRECTORY_VALUE = "--target-directory=";
const TRANSFERS = new Set(["cp", "ln", "mv"]);
const OPERAND_KINDS: ReadonlyMap<string, readonly [HomeWrite["kind"], string]> = new Map([
  ["mkdir", ["directory", "m mode"]],
  ["rm", ["removed", ""]],
  ["rmdir", ["removed", ""]],
  ["tee", ["file", ""]],
  ["touch", ["file", "A d r t date reference"]],
  ["truncate", ["file", "r s reference size"]],
]);
const TRANSFER_VALUES = "S suffix";
const CLUSTER = /^-\w+$/;

export function homeReason(path: string): string {
  return `${path} is ari's own file in your home directory (~/.ari); ari's commands change it, an agent does not`;
}

export async function homeProblem(projects: ProjectFinder, target: HomeWrite): Promise<string | null> {
  const plain = { ...target, rest: [] };
  return touchesHome(plain) ? exemptOrReason(projects, plain) : null;
}

export async function homeShellProblem(projects: ProjectFinder, command: string, cwd: string): Promise<string | null> {
  for (const target of homeTargets(command, cwd, 0, false)) {
    if (!touchesHome(target)) continue;
    const problem = await exemptOrReason(projects, target);
    if (problem !== null) return problem;
  }
  return null;
}

export function commandLines(text: string, depth = 0): ShellCommand[] {
  if (depth > NESTING_LIMIT) return [];
  const commands = shellCommands(text);
  const nested = commands.flatMap((command) => codeOf(command).flatMap((code) => commandLines(code, depth + 1)));
  return [...commands, ...nested];
}

function guardedPlaces(): string[] {
  const home = resolve(userHome(process.env));
  return [
    ...new Set([join(home, ARI_DIRECTORY), join(canonicalPath(home), ARI_DIRECTORY), canonicalPath(userState())]),
  ];
}

function formsOf(path: string): string[] {
  return [...new Set([path, join(canonicalPath(dirname(path)), basename(path)), canonicalPath(path)])];
}

function touchesHome({ kind, path, rest }: HomeTarget): boolean {
  const places = guardedPlaces();
  const forms = formsOf(path);
  if (forms.some((form) => places.some((place) => inside(place, form) !== null))) return true;
  return forms.slice(0, 2).some((form) =>
    places.some((place) => {
      const below = inside(form, place);
      if (below === null) return false;
      const segments = below.split("/");
      const reached = segments.every((name, index) => {
        const pattern = rest[index];
        return pattern === undefined || matchesSegment(pattern, name);
      });
      return reached && (kind === "removed" || rest.length >= segments.length);
    }),
  );
}

async function exemptOrReason(projects: ProjectFinder, target: HomeTarget): Promise<string | null> {
  const governing = await projects.governing(canonicalPath(target.path));
  return governing.some((project) => agentWritable(project, target)) ? null : homeReason(target.path);
}

function agentWritable({ root }: Project, { kind, path, rest }: HomeTarget): boolean {
  const state = join(root, ARI_DIRECTORY);
  const places = guardedPlaces();
  if (!places.includes(state) && !places.includes(canonicalPath(state))) return false;
  const named = rest.map((segment) => segment.replace(WILDCARD, ANY_FILE));
  return formsOf(path).some((form) => {
    const file = inside(root, form);
    if (file === null || file.length === 0) return false;
    const full = [file, ...named].join("/");
    const probe = kind === "file" || named.length > 0 ? full : `${full}/${ANY_FILE}`;
    return matchesAny(probe, AGENT_WRITABLE_ARI);
  });
}

function homeTargets(text: string, cwd: string, depth: number, assigned: boolean): HomeTarget[] {
  if (depth > NESTING_LIMIT) return [];
  const plain = shellCommands(text);
  const fixed = assigned || plain.some(assignsHome);
  const commands = fixed ? plain : shellCommands(withHomeMark(text));
  const { directory, steps } = shellSteps(commands, cwd);
  const bases = basesOf(commands, cwd);
  const own = steps.flatMap(({ command, targets }, index): HomeTarget[] => [
    ...(command.literal ? targets.map((target) => ({ ...target, rest: [] })) : []),
    ...positionTargets(command, bases[index] ?? null),
  ]);
  const nested = plain.flatMap((command) =>
    codeOf(command).flatMap((code) => homeTargets(code, directory, depth + 1, fixed)),
  );
  return [...own, ...nested].map(unmarked);
}

function assignsHome(command: ShellCommand): boolean {
  if (prefixAssignments(command).some((word) => HOME_WORD.test(word))) return true;
  const [name = "", ...args] = simpleWords(command);
  return ASSIGNERS.has(name) && args.some((word) => HOME_WORD.test(word));
}

function withHomeMark(text: string): string {
  return text.replace(TILDE, (_, before: string) => `${before}${HOME_MARK}`).replace(HOME_VARIABLE, () => HOME_MARK);
}

function unmarked(target: HomeTarget): HomeTarget {
  const { path } = target;
  if (path !== HOME_MARK && !path.startsWith(`${HOME_MARK}/`)) return target;
  return { ...target, path: join(resolve(userHome(process.env)), path.slice(HOME_MARK.length)) };
}

function basesOf(commands: readonly ShellCommand[], cwd: string): (string | null)[] {
  let base: string | null = cwd;
  let directory = cwd;
  let leading = true;
  return commands.map((command, index) => {
    const current = base;
    if (!isDirectoryCommand(command)) {
      leading = false;
      return current;
    }
    const [name = "", moved = "-", ...rest] = simpleWords(command);
    leading &&= name === CD && command.literal && !isOption(moved) && rest.length === 0;
    leading &&= SEQUENTIAL.has(command.before) && SEQUENTIAL.has(commands[index + 1]?.before ?? "");
    directory = leading ? resolve(directory, moved) : directory;
    base = leading ? directory : null;
    return current;
  });
}

function codeOf(command: ShellCommand): string[] {
  return [...shellCode(command), ...command.expanded.flatMap(substitutions)];
}

function shellCode(command: ShellCommand): string[] {
  const runner = runnerOf(command);
  if (runner === null) return [];
  if (runner.name === EVAL) return [runner.rest.join(" ")];
  if (!SHELL.test(runner.name)) return [];
  const flag = runner.rest.findIndex((word) => SHELL_CODE.test(word));
  const code = flag === -1 ? undefined : runner.rest.slice(flag + 1).find((word) => !isOption(word));
  if (code !== undefined) return [code];
  return flag === -1 && !runner.rest.some((word) => !isOption(word)) ? command.documents : [];
}

function substitutions(text: string): string[] {
  const found: string[] = [];
  for (
    let start = text.indexOf(SUBSTITUTION_START);
    start !== -1;
    start = text.indexOf(SUBSTITUTION_START, start + 1)
  ) {
    const end = closingParenthesis(text, start + 1);
    if (end !== -1) found.push(text.slice(start + 2, end));
  }
  const ticks = text.split(BACKTICK);
  for (let index = 1; index < ticks.length - 1; index += 2) found.push(ticks[index] ?? "");
  return found;
}

function closingParenthesis(text: string, open: number): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    if (text[index] === "(") depth += 1;
    if (text[index] === ")") depth -= 1;
    if (depth === 0) return index;
  }
  return -1;
}

function positionTargets(command: ShellCommand, base: string | null): HomeTarget[] {
  const [name = "", ...args] = simpleWords(command);
  const [kind, valued] = OPERAND_KINDS.get(name) ?? [];
  const kinded: Kinded[] = [
    ["file", command.outputs],
    ...(kind === undefined ? [] : [[kind, operands(args, valued)] as Kinded]),
    ...(TRANSFERS.has(name) ? transferKinds(name, args) : []),
  ];
  return kinded.flatMap(([written, words]) =>
    words.flatMap((word) => bracesOf(word).flatMap((expanded) => patternTarget(written, expanded, base) ?? [])),
  );
}

function transferKinds(name: string, args: readonly string[]): Kinded[] {
  const named = targetDirectory(args);
  const files = operands(args, TRANSFER_VALUES).filter((file) => file !== named);
  const into = named ?? (files.length < 2 ? null : (files.at(-1) ?? null));
  const sources = named === null ? files.slice(0, -1) : files;
  if (into === null) return [];
  return [
    ["file", [into, ...sources.map((source) => join(into, basename(source)))]],
    ["removed", name === "mv" ? sources : []],
  ];
}

function targetDirectory(args: readonly string[]): string | null {
  for (const [index, arg] of args.entries()) {
    if (arg.startsWith(TARGET_DIRECTORY_VALUE)) return arg.slice(TARGET_DIRECTORY_VALUE.length);
    if (TARGET_DIRECTORY.test(arg)) return args[index + 1] ?? null;
  }
  return null;
}

function operands(args: readonly string[], valued = ""): string[] {
  const options = new Set(valued.split(" "));
  const end = args.indexOf(END_OF_OPTIONS);
  const before = end === -1 ? args : args.slice(0, end);
  const found: string[] = [];
  for (let index = 0; index < before.length; index += 1) {
    const arg = before[index] ?? "";
    if (!isOption(arg)) found.push(arg);
    else if (options.has(optionName(arg))) index += 1;
  }
  return [...found, ...(end === -1 ? [] : args.slice(end + 1))].filter((word) => word.length > 0);
}

function optionName(arg: string): string {
  if (arg.startsWith("--")) return arg.slice(2);
  return CLUSTER.test(arg) ? arg.slice(-1) : "";
}

function bracesOf(word: string): string[] {
  const words = braceWords(word);
  if (words.length !== 1 || words[0] !== word || !CHOICE.test(word)) return words;
  let wild = word;
  for (let before = ""; before !== wild; ) {
    before = wild;
    wild = wild.replace(BRACE_GROUP, ANY_BRACE);
  }
  return [wild];
}

function patternTarget(kind: HomeWrite["kind"], word: string, base: string | null): HomeTarget | null {
  if (base === null && !isAbsolute(word)) return null;
  const segments = word.split("/");
  const first = segments.findIndex((segment) => DYNAMIC.test(segment));
  const fixed = first === -1 ? segments : segments.slice(0, first);
  const rest = first === -1 ? [] : segments.slice(first).filter((segment) => segment.length > 0);
  const prefix = fixed.join("/") || (isAbsolute(word) ? "/" : DOT);
  return { kind, path: resolve(base ?? "/", prefix), rest };
}

function matchesSegment(pattern: string, name: string): boolean {
  if (!DYNAMIC.test(pattern)) return pattern === name;
  if (pattern.includes(VARIABLE)) return false;
  if (name.startsWith(DOT) && !pattern.startsWith(DOT) && !pattern.startsWith(ANY_BRACE)) return false;
  return segmentPattern(pattern)?.test(name) ?? false;
}

function segmentPattern(pattern: string): RegExp | null {
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const character = pattern[index] ?? "";
    const close = character === "[" ? pattern.indexOf("]", index + 2) : -1;
    if (character === "*" || character === ANY_BRACE) source += "[^/]*";
    else if (character === "?") source += "[^/]";
    else if (close !== -1) {
      source += `[${pattern
        .slice(index + 1, close)
        .replace(NEGATED_CLASS, "^")
        .replace(BACKSLASH, "\\\\")}]`;
      index = close;
    } else source += character.replace(SPECIAL, "\\$&");
  }
  try {
    return new RegExp(`^${source}$`);
  } catch {
    return null;
  }
}
