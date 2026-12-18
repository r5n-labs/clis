import { basename, isAbsolute, join, resolve } from "node:path";
import { canonicalPath, inside, isDirectory } from "./projects";
import { baseName, type GitCall, gitCall, INTERPRETER, SHELL, type ShellCommand } from "./shell-words";
import type { WriteTarget } from "./write-policy";

export type ShellStep = { command: ShellCommand; targets: WriteTarget[]; resolved: boolean; hiddenOutput: boolean };
export type Runner = { name: string; rest: string[] };
export type GitTree = { workTree: string | null; gitDirectory: boolean };
type ShellSteps = { directory: string; steps: ShellStep[] };

type Writes = { removed?: string[]; written?: string[]; created?: string[] };

const ASSIGNMENT = /^[A-Za-z_]\w*\+?=/;
const PREFIXES = new Set("! { builtin command do elif else env exec if nohup sudo then time until while".split(" "));
const OPERAND_WRITERS: ReadonlyMap<string, readonly [keyof Writes, string]> = new Map([
  ["mkdir", ["created", "m mode"]],
  ["rm", ["removed", ""]],
  ["rmdir", ["removed", ""]],
  ["tee", ["written", ""]],
  ["touch", ["written", "A d r t date reference"]],
  ["truncate", ["written", "r s reference size"]],
]);
const READERS = new Set(
  "ari ariadne cat cd diff echo egrep file gh grep head jq ls popd printf pushd rg tail test wc".split(" "),
);
const GIT_READERS = new Set("add blame branch commit diff fetch grep log ls-files push show status tag".split(" "));
const WRAPPERS = new Set("caffeinate chrt doas flock ionice nice setsid stdbuf taskset timeout xargs".split(" "));
const EVAL = "eval";
const OPTION = "-";
const FIND_ACTIONS = new Set("-delete -exec -execdir -ok -okdir -fprint -fprint0 -fprintf -fls".split(" "));
const SEQUENTIAL = new Set(["", "&&", ";", "\n"]);
const TRANSFER_VALUES = "S suffix";
const IN_PLACE = /^(?:-[a-z0-9E]*i|--in-place)/;
const SED_SCRIPT = /^(?:-[a-zA-Z0-9]*[ef]|--expression|--file)/;
const SED_FILE = /^(?:-[a-zA-Z0-9]*f|--file)/;
const SED_EXPRESSION = /^(?:-[a-zA-Z0-9]*e|--expression)$/;
const SED_EXPRESSION_VALUE = "--expression=";
const SED_VALUES = "e f l expression file line-length";
const SED_ADDRESS = String.raw`(?:\d+|\$|\/(?:[^\\\/\n]|\\.)*\/)`;
const SED_PRINT = new RegExp(`^(?:${SED_ADDRESS}(?:,${SED_ADDRESS})?)?[pd=]$`);
const PERL_SCRIPT = /^-[a-zA-Z0-9]*[eE]/;
const PERL_VALUES = "e E";
const CLUSTER = /^-\w+$/;
const BACKUP_SUFFIX = /^\.\w+$/;
const TARGET_DIRECTORY = /^(?:-[a-zA-Z]*t$|--target-directory)/;
const TARGET_DIRECTORY_VALUE = "--target-directory=";
const LINKS = /^(?:--link|--symbolic-link|-[a-zA-Z]*[ls][a-zA-Z]*)$/;
const STAGED = /^(?:--staged|-[A-Za-z]*S)/;
const WORKTREE = /^(?:--worktree|-[A-Za-z]*W)/;
const OWN_OUTPUT = /^\/(?:dev\/(?:stdout|stderr|fd\/[12])|proc\/(?:self|thread-self)\/fd\/[12])$/;
const OTHER_DESCRIPTOR = /^\/(?:dev\/(?:stdin|fd\/\d+)|proc\/(?:self|thread-self)\/fd\/\d+)$/;
const DD_OUTPUT = "of=";
const END_OF_OPTIONS = "--";
const CURRENT = ".";
const GIT_WORK_TREE_VARIABLE = "GIT_WORK_TREE=";
const GIT_DIR_VARIABLE = "GIT_DIR=";

export const SED_SUBSTITUTION = /^s([^\\\n])(?:(?!\1)[^\\\n]|\\.)*\1(?:(?!\1)[^\\\n]|\\.)*\1[gpIiMm\d]*$/;
const SED_COMMAND = /^s([^\\\n])(?:(?!\1)[^\\\n]|\\.)*\1((?:(?!\1)[^\\\n]|\\.)*)\1([\s\S]*)$/;

export const CD = "cd";
export const PUSHD = "pushd";
export const POPD = "popd";
const DIRECTORY_COMMANDS = new Set([CD, POPD, PUSHD]);

export function shellSteps(commands: readonly ShellCommand[], cwd: string): ShellSteps {
  let base: string | null = cwd;
  let directory = cwd;
  let leading = true;
  const steps = commands.map((command, index): ShellStep => {
    const step = shellStep(command, base);
    const [name = "", moved = "-", ...rest] = simpleWords(command);
    if (!DIRECTORY_COMMANDS.has(name)) {
      leading = false;
      return step;
    }
    leading &&= name === CD && command.literal && !isOption(moved) && rest.length === 0;
    leading &&= SEQUENTIAL.has(command.before) && SEQUENTIAL.has(commands[index + 1]?.before ?? "");
    directory = leading ? resolve(directory, moved) : directory;
    base = leading ? directory : null;
    return step;
  });
  return { directory, steps };
}

export function simpleWords(command: ShellCommand): string[] {
  const [program, ...rest] = commandWords(command);
  return program === undefined ? [] : [baseName(program), ...rest];
}

export function commandWords({ words }: ShellCommand): string[] {
  const start = words.findIndex((word) => !ASSIGNMENT.test(word) && !PREFIXES.has(word));
  return start === -1 ? [] : words.slice(start);
}

export function prefixAssignments({ words }: ShellCommand): string[] {
  const start = words.findIndex((word) => !ASSIGNMENT.test(word) && !PREFIXES.has(word));
  return (start === -1 ? words : words.slice(0, start)).filter((word) => ASSIGNMENT.test(word));
}

export function gitTree(command: ShellCommand, call: GitCall): GitTree {
  const assigned = prefixAssignments(command);
  const variable = (prefix: string): string | undefined =>
    assigned
      .filter((word) => word.startsWith(prefix))
      .at(-1)
      ?.slice(prefix.length);
  return {
    gitDirectory: call.gitDirectory || variable(GIT_DIR_VARIABLE) !== undefined,
    workTree: call.workTree ?? variable(GIT_WORK_TREE_VARIABLE) ?? null,
  };
}

export function pathspecBase(directory: string, workTree: string): string {
  const top = resolve(directory, workTree);
  return inside(canonicalPath(top), canonicalPath(directory)) === null ? top : directory;
}

export function isDirectoryCommand(command: ShellCommand): boolean {
  return DIRECTORY_COMMANDS.has(simpleWords(command)[0] ?? "");
}

export function isReader(command: ShellCommand): boolean {
  const [name = "", ...args] = simpleWords(command);
  if (DIRECTORY_COMMANDS.has(name)) return false;
  if (READERS.has(name)) return true;
  if (name === "git") return GIT_READERS.has(gitCall(args)?.subcommand ?? "");
  if (name === "find") return !args.some((arg) => FIND_ACTIONS.has(arg));
  return name === "sed" && sedReads(args);
}

export function sedScripts(args: readonly string[]): string[] {
  const scripts: string[] = [];
  const end = args.indexOf(END_OF_OPTIONS);
  const options = end === -1 ? args : args.slice(0, end);
  for (let index = 0; index < options.length; index += 1) {
    const arg = options[index] ?? "";
    if (arg.startsWith(SED_EXPRESSION_VALUE)) scripts.push(arg.slice(SED_EXPRESSION_VALUE.length));
    else if (SED_EXPRESSION.test(arg)) {
      scripts.push(options[index + 1] ?? "");
      index += 1;
    }
  }
  if (args.some((arg) => SED_SCRIPT.test(arg))) return scripts;
  const [first] = withoutBackupSuffix(operands(args, SED_VALUES));
  return first === undefined ? [] : [first];
}

export function copySources(args: readonly string[]): string[] {
  if (args.some((arg) => TARGET_DIRECTORY.test(arg) || LINKS.test(arg))) return [];
  return operands(args, TRANSFER_VALUES).slice(0, -1);
}

export function transferredPaths(args: readonly string[]): string[] {
  const named = targetDirectory(args);
  const files = operands(args, TRANSFER_VALUES).filter((file) => file !== named);
  const into = named ?? (files.length < 2 ? undefined : files.at(-1));
  const sources = named === null ? files.slice(0, -1) : files;
  return into === undefined ? [] : sources.map((source) => join(into, basename(source)));
}

export function sedParts(script: string): string[] | null {
  const match = SED_COMMAND.exec(script);
  return match === null ? null : match.slice(2);
}

export function isOption(word: string): boolean {
  return word.startsWith(OPTION);
}

export function runsCode(name: string): boolean {
  return SHELL.test(name) || INTERPRETER.test(name) || name === EVAL;
}

export function runnerOf(command: ShellCommand): Runner | null {
  const words = commandWords(command);
  const names = words.map(baseName);
  const [program = ""] = names;
  const wrapped = WRAPPERS.has(program) || isOption(program);
  const at = runsCode(program) ? 0 : wrapped ? names.findIndex(runsCode) : -1;
  const name = names[at];
  return name === undefined ? null : { name, rest: words.slice(at + 1) };
}

function targetDirectory(args: readonly string[]): string | null {
  for (const [index, arg] of args.entries()) {
    if (arg.startsWith(TARGET_DIRECTORY_VALUE)) return arg.slice(TARGET_DIRECTORY_VALUE.length);
    if (TARGET_DIRECTORY.test(arg)) return args[index + 1] ?? null;
  }
  return null;
}

function sedReads(args: readonly string[]): boolean {
  if (args.some((arg) => IN_PLACE.test(arg) || SED_FILE.test(arg))) return false;
  const scripts = sedScripts(args);
  return scripts.length > 0 && scripts.every((script) => SED_SUBSTITUTION.test(script) || SED_PRINT.test(script));
}

function operands(args: readonly string[], valued = ""): string[] {
  const options = new Set(valued.split(" "));
  const end = args.indexOf(END_OF_OPTIONS);
  const found: string[] = [];
  const before = end === -1 ? args : args.slice(0, end);
  for (let index = 0; index < before.length; index += 1) {
    const arg = before[index] ?? "";
    if (!arg.startsWith("-")) found.push(arg);
    else if (options.has(optionName(arg))) index += 1;
  }
  return [...found, ...(end === -1 ? [] : args.slice(end + 1))].filter((word) => word.length > 0);
}

function optionName(arg: string): string {
  if (arg.startsWith("--")) return arg.slice(2);
  return CLUSTER.test(arg) ? arg.slice(-1) : "";
}

function shellStep(command: ShellCommand, base: string | null): ShellStep {
  if (!command.literal) return { command, hiddenOutput: command.outputs.length > 0, resolved: false, targets: [] };
  const [name = "", ...args] = simpleWords(command);
  const call = name === "git" ? gitCall(args) : null;
  const moved = base === null ? null : resolve(base, ...(call?.directories ?? []));
  const workTree = call === null ? null : gitTree(command, call).workTree;
  const from = moved === null || workTree === null ? moved : pathspecBase(moved, workTree);
  const writes = call === null ? commandWrites(name, args, base) : gitWrites(call.subcommand, call.args, from);
  const outputs = targets(base, "file", command.outputs);
  const located = [
    ...outputs,
    ...targets(from, "file", writes?.written),
    ...targets(from, "directory", writes?.created),
    ...targets(from, "removed", writes?.removed),
  ];
  const known = located.filter((target): target is WriteTarget => target !== null);
  const hiddenOutput = outputs.some((target) => target === null);
  return { command, hiddenOutput, resolved: writes !== null && known.length === located.length, targets: known };
}

function targets(
  base: string | null,
  kind: WriteTarget["kind"],
  paths: readonly string[] = [],
): (WriteTarget | null)[] {
  return paths.flatMap((path) => {
    if (base === null && !isAbsolute(path)) return null;
    const target = resolve(base ?? path, path);
    if (OWN_OUTPUT.test(target)) return [];
    if (OTHER_DESCRIPTOR.test(target)) return null;
    const existing = kind !== "removed" && isDirectory(target);
    if (existing && kind === "directory") return [];
    return { kind: existing ? "directory" : kind, path: target };
  });
}

function commandWrites(name: string, args: readonly string[], base: string | null): Writes | null {
  const [kind, valued] = OPERAND_WRITERS.get(name) ?? [];
  if (kind !== undefined) return { [kind]: operands(args, valued) };
  switch (name) {
    case "dd":
      return { written: args.filter((arg) => arg.startsWith(DD_OUTPUT)).map((arg) => arg.slice(DD_OUTPUT.length)) };
    case "cp":
    case "ln":
    case "mv":
      return transferWrites(name, args, base);
    case "sed":
      return { written: inPlaceFiles(args, SED_VALUES, SED_SCRIPT) ?? [] };
    case "perl": {
      const written = inPlaceFiles(args, PERL_VALUES, PERL_SCRIPT);
      return written === null ? null : { written };
    }
    default:
      return READERS.has(name) ? {} : null;
  }
}

function gitWrites(subcommand: string, args: readonly string[], base: string | null): Writes | null {
  switch (subcommand) {
    case "checkout":
      return args.includes(END_OF_OPTIONS) ? { removed: args.slice(args.indexOf(END_OF_OPTIONS) + 1) } : null;
    case "restore": {
      const unstages = args.some((arg) => STAGED.test(arg)) && !args.some((arg) => WORKTREE.test(arg));
      return unstages ? {} : { removed: operands(args, "s source pathspec-from-file") };
    }
    case "rm":
    case "mv":
      return commandWrites(subcommand, args, base);
    default:
      return GIT_READERS.has(subcommand) ? {} : null;
  }
}

function transferWrites(name: string, args: readonly string[], base: string | null): Writes | null {
  if (args.some((arg) => TARGET_DIRECTORY.test(arg))) return null;
  const files = operands(args, TRANSFER_VALUES);
  const [into = CURRENT, sources] = files.length < 2 ? [CURRENT, files] : [files.at(-1), files.slice(0, -1)];
  const directory = into.endsWith("/") || isDirectory(resolve(base ?? CURRENT, into));
  return {
    removed: name === "mv" ? sources : [],
    written: directory ? sources.map((source) => join(into, basename(source))) : [into],
  };
}

function inPlaceFiles(args: readonly string[], values: string, script: RegExp): string[] | null {
  if (!args.some((arg) => IN_PLACE.test(arg))) return null;
  const suffixed = withoutBackupSuffix(operands(args, values));
  return args.some((arg) => script.test(arg)) ? suffixed : suffixed.slice(1);
}

function withoutBackupSuffix(files: readonly string[]): string[] {
  return files.length > 1 && BACKUP_SUFFIX.test(files[0] ?? "") ? files.slice(1) : [...files];
}
