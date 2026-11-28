import { Exit } from "@r5n/cli-core";
import { HOME_ENV, HOME_FLAG, type HomeResolution, workingDirectoryHome } from "./home";

export type RequestKind = "diagnose" | "help" | "read" | "write";

const END_OF_OPTIONS = "--";
const HELP_FLAGS: ReadonlySet<string> = new Set(["--help", "-h"]);
const META_FLAGS: ReadonlySet<string> = new Set([...HELP_FLAGS, "--version", "-v"]);
const HELP_COMMAND = "help";
const DIAGNOSE_COMMAND = "doctor";
const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set(["logs", "profile list", "status"]);

export function requestKind(argv: readonly string[]): RequestKind {
  const options = beforeEndOfOptions(argv);
  const operands = argv.slice(options.length + 1);
  const command = options.find((token) => !token.startsWith("-")) ?? operands[0];

  if (command === undefined) return options.every((token) => META_FLAGS.has(token)) ? "help" : "write";
  if (command === HELP_COMMAND) return "help";
  if (command === DIAGNOSE_COMMAND) return "diagnose";

  const rest = argv.slice(argv.indexOf(command) + 1);
  if (printsCommandHelp(options, rest)) return "help";
  return READ_ONLY_COMMANDS.has(command) || READ_ONLY_COMMANDS.has(`${command} ${rest[0]}`) ? "read" : "write";
}

export function ignoredWorkingDirectoryHome(
  { home, source }: HomeResolution,
  kind: RequestKind,
  cwd: string,
): string | undefined {
  if (kind === "help" || kind === "diagnose") return undefined;
  const other = workingDirectoryHome(home, cwd);
  if (!other || source !== "default" || kind !== "write") return other;

  throw new Exit(
    `This directory holds the Hydra home ${other}, but no home was selected, so this command would act on ${home}`,
    `Pass ${HOME_FLAG} <path> or set ${HOME_ENV} to choose ${other} or ${home}`,
  );
}

function printsCommandHelp(options: readonly string[], rest: readonly string[]): boolean {
  const [next] = rest;
  if (hasHelpFlag(options) && (next === undefined || next.startsWith("-"))) return true;
  return hasHelpFlag(beforeEndOfOptions(rest));
}

function hasHelpFlag(tokens: readonly string[]): boolean {
  return tokens.some((token) => HELP_FLAGS.has(token));
}

function beforeEndOfOptions(argv: readonly string[]): readonly string[] {
  const end = argv.indexOf(END_OF_OPTIONS);
  return end < 0 ? argv : argv.slice(0, end);
}
