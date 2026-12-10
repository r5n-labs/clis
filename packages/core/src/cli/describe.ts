import type { ArgDefinition, ArgType, ArgValue, CliInfo, CommandShape, CommandTier } from "../command";
import { toKebabCase } from "../util/mri-utils";
import { EXIT_CODE_DESCRIPTIONS, GLOBAL_ARGS } from "./global-args";
import type { RetiredCommand, Suggestion } from "./types";

export type OptionDescription = {
  name: string;
  flag: string;
  alias?: string;
  type: ArgType;
  default?: ArgValue;
  displayDefault?: string;
  description: string;
};

export type PositionalDescription = { name: string; required: boolean; variadic: boolean; description: string };

export type CommandDescription = {
  name: string;
  path: string;
  description: string;
  tier: CommandTier;
  json: boolean;
  prompts: boolean;
  passthrough: boolean;
  positionals: PositionalDescription[];
  options: OptionDescription[];
  examples: string[];
  commands: CommandDescription[];
};

export type CliDescription = {
  name: string;
  bin: string;
  version?: string;
  description?: string;
  suggestions: Suggestion[];
  exitCodes: Record<string, string>;
  options: OptionDescription[];
  commands: CommandDescription[];
  retired: RetiredCommand[];
};

export function describeCli(
  cli: CliInfo,
  commands: readonly CommandShape[],
  suggestions: readonly Suggestion[],
  retired: readonly RetiredCommand[],
): CliDescription {
  return {
    name: cli.name,
    bin: cli.bin,
    version: cli.version,
    description: cli.description,
    suggestions: [...suggestions],
    exitCodes: { ...EXIT_CODE_DESCRIPTIONS },
    options: describeOptions(GLOBAL_ARGS),
    commands: commands.map((command) => describeCommand(command, `${cli.bin} ${command.name}`)),
    retired: retired.map(({ path, replacement, hint }) => ({
      path: `${cli.bin} ${path}`,
      replacement,
      ...(hint === undefined ? {} : { hint }),
    })),
  };
}

export function describeCommand(command: CommandShape, path: string): CommandDescription {
  return {
    name: command.name,
    path,
    description: command.description,
    tier: command.tier,
    json: command.json,
    prompts: command.prompts,
    passthrough: command.passthrough,
    positionals: Object.entries(command.positionals).map(([name, def]) => ({
      name,
      required: def.required ?? false,
      variadic: def.variadic ?? false,
      description: def.description ?? "",
    })),
    options: describeOptions(command.args),
    examples: [...command.examples],
    commands: command.subcommands.map((subcommand) => describeCommand(subcommand, `${path} ${subcommand.name}`)),
  };
}

function describeOptions(argDefs: Record<string, ArgDefinition>): OptionDescription[] {
  return Object.entries(argDefs).map(([name, def]) => ({
    name,
    flag: `--${toKebabCase(name)}`,
    ...(def.alias ? { alias: `-${def.alias}` } : {}),
    type: def.type,
    ...(def.default === undefined ? {} : { default: def.default }),
    ...(def.displayDefault === undefined ? {} : { displayDefault: def.displayDefault }),
    description: def.description ?? "",
  }));
}
