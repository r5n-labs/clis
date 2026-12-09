import {
  type ArgDefinition,
  attempt,
  type CommandShape,
  Exit,
  GLOBAL_ARGS,
  parseGlobalArgs,
  resolveRequest,
} from "@r5n/cli-core";
import { HOME_ENV, HOME_FLAG, type HomeResolution, workingDirectoryHome } from "./home";
import { HYDRA_COMMANDS, RETIRED_COMMANDS } from "./hydra-cli";

export type RequestKind = "diagnose" | "help" | "read" | "write";

type CommandRequest = ReturnType<typeof parseGlobalArgs>;

type ReadMode = (request: CommandRequest) => boolean;

const END_OF_OPTIONS = "--";
const PATH_SEPARATOR = " ";
const DIAGNOSE_COMMAND = "doctor";
const COMMAND_FLAGS = { help: GLOBAL_ARGS.help, json: GLOBAL_ARGS.json };
const RETIRED_PATHS: ReadonlySet<string> = new Set(RETIRED_COMMANDS.map((entry) => entry.path));
const SINK_FLAGS = ["argv", "botTokenFile", "channelId", "webhookFile"] as const;
const JSON_FLAG = /^(?:--json(?:=true)?|-[^-=]*j[^-=]*(?:=true)?)$/;

const READ_MODES: Readonly<Record<string, ReadMode>> = {
  alerts: ({ command, flags }) => command === undefined && SINK_FLAGS.every((flag) => flags[flag] === undefined),
  logs: () => true,
  profile: ({ flags }) => flags.default !== true && flags.remove !== true,
  service: () => true,
  "service install": ({ flags }) => flags.dryRun === true,
  status: () => true,
};

export function requestKind(argv: readonly string[]): RequestKind {
  const { kind, path } = resolveRequest(HYDRA_COMMANDS, argv, RETIRED_COMMANDS);
  if (kind === "help" || kind === "version") return "help";
  if (kind === "menu") return "write";

  const key = path.join(PATH_SEPARATOR);
  const command = commandAt(path);
  if (!command || RETIRED_PATHS.has(key)) return "help";
  if (key === DIAGNOSE_COMMAND) return "diagnose";

  const request = commandRequest(argv, path, command);
  if (!request) return "write";
  if (unknownSubcommand(command, request)) return "help";
  return READ_MODES[key]?.(request) ? "read" : "write";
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

function commandAt(path: readonly string[]): CommandShape | undefined {
  let level: readonly CommandShape[] = HYDRA_COMMANDS;
  let command: CommandShape | undefined;
  for (const word of path) {
    command = level.find((candidate) => candidate.name === word);
    if (!command) return undefined;
    level = command.subcommands;
  }
  return command;
}

function commandRequest(
  argv: readonly string[],
  path: readonly string[],
  command: CommandShape,
): CommandRequest | undefined {
  const top = attempt(() => parseGlobalArgs([...argv], GLOBAL_ARGS, COMMAND_FLAGS));
  if (!top) return undefined;
  const tokens = path.slice(1).reduce((rest, word) => rest.toSpliced(rest.indexOf(word), 1), top.restArgs);
  const definitions = withoutDefaults({ ...command.args, ...COMMAND_FLAGS });
  return attempt(() => parseGlobalArgs(tokens, definitions, definitions));
}

function withoutDefaults(definitions: Record<string, ArgDefinition>): Record<string, ArgDefinition> {
  return Object.fromEntries(
    Object.entries(definitions).map(([name, { default: _, ...definition }]) => [name, definition]),
  );
}

function unknownSubcommand(command: CommandShape, request: CommandRequest): boolean {
  return (
    command.subcommands.length > 0 && request.command !== undefined && Object.keys(command.positionals).length === 0
  );
}
