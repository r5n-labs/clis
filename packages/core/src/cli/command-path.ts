import type { CommandShape } from "../command";
import type { UsageError } from "../exit";
import { unknownCommand } from "../util/misc";
import { locateCommand, parseCommandArgs, validateKnownArgs } from "../util/mri-utils";
import { HELP_ARGS, HELP_COMMAND } from "./global-args";

const GROUP_LEVEL_FLAG = /^(?:--no-(?:help|json)|(?:--(?:help|json)|-[hj]+)(?:=(?:true|false))?)$/;
const HELP_ALL_FLAG = /^(?:--no-all|--all(?:=(?:true|false))?)$/;
const OPTION_PREFIX = "-";

export type CommandTree<T> = CommandShape & { readonly subcommands: readonly T[] };

export type CommandWalk<T> = {
  command?: T;
  names: string[];
  tokens: string[];
  unknown?: string;
  siblings: readonly T[];
};

export type Target<T> = { command: T; path: string; tokens: string[] };

export type HelpRequest = { all: boolean; words: string[] };

export function findCommand<T extends CommandShape>(commands: readonly T[], name: string): T | undefined {
  return commands.find((command) => command.name === name);
}

export function walkCommands<T extends CommandTree<T>>(
  commands: readonly T[],
  name: string,
  tokens: string[],
): CommandWalk<T> {
  const command = findCommand(commands, name);
  if (!command) return { names: [], siblings: commands, tokens, unknown: name };
  return descend(command, [command.name], tokens);
}

function descend<T extends CommandTree<T>>(command: T, names: string[], tokens: string[]): CommandWalk<T> {
  const found = { command, names, siblings: command.subcommands, tokens };
  if (command.subcommands.length === 0) return found;

  const index = tokens.findIndex((token) => !GROUP_LEVEL_FLAG.test(token));
  const next = tokens[index];
  if (next === undefined || next.startsWith(OPTION_PREFIX)) return found;

  const subcommand = findCommand(command.subcommands, next);
  if (subcommand) return descend(subcommand, [...names, subcommand.name], tokens.toSpliced(index, 1));
  if (command.run && Object.keys(command.positionals).length > 0) return found;
  return { ...found, unknown: next };
}

export function locate<T extends CommandTree<T>>(
  commands: readonly T[],
  bin: string,
  name: string,
  tokens: string[],
): Target<T> | UsageError {
  const walk = walkCommands(commands, name, tokens);
  const path = [bin, ...walk.names].join(" ");
  if (walk.unknown === undefined && walk.command) return { command: walk.command, path, tokens: walk.tokens };

  const word = walk.unknown ?? name;
  return unknownCommand(word, word === HELP_COMMAND ? [] : candidateNames(walk.siblings), path);
}

export function leadingWords(tokens: readonly string[]): string[] {
  const words: string[] = [];
  for (const token of tokens) {
    if (GROUP_LEVEL_FLAG.test(token)) continue;
    if (token.startsWith(OPTION_PREFIX)) break;
    words.push(token);
  }
  return words;
}

export function helpRequest(tokens: string[], hint: string): HelpRequest {
  const { args } = parseCommandArgs(tokens, HELP_ARGS);
  validateKnownArgs(args, HELP_ARGS, hint, tokens);
  const { command, restArgs } = locateCommand(tokens, HELP_ARGS);
  const rest = restArgs.filter((token) => !HELP_ALL_FLAG.test(token));
  return { all: args.all === true, words: command === undefined ? [] : [command, ...leadingWords(rest)] };
}

function candidateNames(commands: readonly CommandShape[]): string[] {
  const internal = commands.filter((command) => command.tier === "internal");
  return [...commands.filter((command) => command.tier !== "internal"), ...internal].map((command) => command.name);
}
