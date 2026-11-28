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
  const end = argv.indexOf(END_OF_OPTIONS);
  const options = end < 0 ? argv : argv.slice(0, end);
  const [command, subcommand] = options.filter((token) => !token.startsWith("-"));

  if (!command) return options.every((token) => META_FLAGS.has(token)) ? "help" : "write";
  if (command === HELP_COMMAND || options.some((token) => HELP_FLAGS.has(token))) return "help";
  if (command === DIAGNOSE_COMMAND) return "diagnose";
  return READ_ONLY_COMMANDS.has(command) || READ_ONLY_COMMANDS.has(`${command} ${subcommand}`) ? "read" : "write";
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
