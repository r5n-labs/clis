import { Exit, GLOBAL_ARGS, parseGlobalArgs } from "@r5n/cli-core";
import { HOME_ARG, HOME_ENV, HOME_FLAG, type HomeResolution, workingDirectoryHome } from "./home";

export type RequestKind = "diagnose" | "help" | "read" | "write";

type Request = ReturnType<typeof parseGlobalArgs>;

const END_OF_OPTIONS = "--";
const HELP_COMMAND = "help";
const DIAGNOSE_COMMANDS: ReadonlySet<string> = new Set([
  "doctor",
  "driver",
  "host serve",
  "host-budget print",
  "toolchain",
]);
const READ_ONLY_COMMANDS: ReadonlySet<string> = new Set([
  "alerts test",
  "guard check",
  "host status",
  "host-budget check",
  "image list",
  "legacy logs",
  "legacy profile list",
  "legacy status",
  "migrate",
  "service print",
]);
const COMMAND_DEPTH = 3;
const CLI_ARGS = { ...GLOBAL_ARGS, home: HOME_ARG };
const COMMAND_ARGS = { help: GLOBAL_ARGS.help, home: HOME_ARG, json: GLOBAL_ARGS.json };
const JSON_FLAG = /^(?:--json(?:=true)?|-[^-=]*j[^-=]*(?:=true)?)$/;

export function requestedCommand(argv: readonly string[]): string | undefined {
  const request = parseRequest(argv);
  return request?.command === HELP_COMMAND ? request.restArgs[0] : request?.command;
}

export function requestKind(argv: readonly string[]): RequestKind {
  const request = parseRequest(argv);
  if (!request) return "write";

  const { command, flags, restArgs } = request;
  if (!command) return flags.version || !flags.interactive ? "help" : "write";
  if (command === HELP_COMMAND) return "help";
  const paths = commandPaths(command, restArgs);
  if (paths.some((path) => DIAGNOSE_COMMANDS.has(path))) return "diagnose";
  if (flags.help) return "help";
  return paths.some((path) => READ_ONLY_COMMANDS.has(path)) ? "read" : "write";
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

export function requestsJson(argv: readonly string[]): boolean {
  const end = argv.indexOf(END_OF_OPTIONS);
  return (end < 0 ? argv : argv.slice(0, end)).some((token) => JSON_FLAG.test(token));
}

function parseRequest(argv: readonly string[]): Request | undefined {
  try {
    return parseGlobalArgs([...argv], CLI_ARGS, COMMAND_ARGS);
  } catch {
    return undefined;
  }
}

function commandPaths(command: string, rest: readonly string[]): string[] {
  const tokens = [command, ...rest.slice(0, COMMAND_DEPTH - 1)];
  return tokens.map((_, index) => tokens.slice(0, index + 1).join(" "));
}
