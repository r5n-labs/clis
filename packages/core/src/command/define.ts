import { toKebabCase } from "../util/mri-utils";
import {
  type ArgDefinitions,
  COMMAND_TIERS,
  type Command,
  type CommandDefinition,
  type CommandShape,
  isCommandTier,
  type PositionalDefinitions,
} from "./types";

const COMMAND_NAME_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const RESERVED_OPTIONS: ReadonlySet<string> = new Set(["help", "json"]);
const ALIAS_PATTERN = /^[a-zA-Z0-9]$/;
const RESERVED_ALIASES: ReadonlySet<string> = new Set(["h", "j"]);

export type CommandFactory<TConfig extends object> = <
  const TArgs extends ArgDefinitions = Record<string, never>,
  const TPositionals extends PositionalDefinitions = Record<string, never>,
>(
  definition: CommandDefinition<TConfig, TArgs, TPositionals>,
) => Command<TConfig, TArgs, TPositionals>;

export function createCommandFactory<TConfig extends object = object>(): CommandFactory<TConfig> {
  return (definition) => {
    const command = {
      args: definition.args ?? {},
      description: definition.description,
      examples: definition.examples ?? [],
      json: definition.json ?? false,
      name: definition.name,
      passthrough: definition.passthrough ?? false,
      positionals: definition.positionals ?? {},
      prompts: definition.prompts ?? false,
      run: definition.run,
      strict: definition.strict ?? true,
      subcommands: definition.subcommands ?? [],
      tier: definition.tier ?? "primary",
    };
    validateCommand(command);
    return Object.freeze(command);
  };
}

export function isCommandName(word: string): boolean {
  return COMMAND_NAME_PATTERN.test(word);
}

export function validateSiblings(owner: string, commands: readonly CommandShape[]): void {
  const duplicate = findDuplicate(commands.map((command) => command.name));
  if (duplicate !== undefined) throw new Error(`${owner} has more than one command named "${duplicate}"`);
}

function validateCommand(command: CommandShape): void {
  const label = `Command "${command.name}"`;
  if (!isCommandName(command.name)) {
    throw new Error(`${label} must be named with a lower-case word such as "list" or "dry-run"`);
  }
  if (!command.run && command.subcommands.length === 0) throw new Error(`${label} needs run or subcommands`);
  if (!isCommandTier(command.tier)) {
    throw new Error(`${label} has the tier "${command.tier}": use ${COMMAND_TIERS.join(", ")}`);
  }

  for (const [name, definition] of Object.entries(command.args)) {
    if (RESERVED_OPTIONS.has(toKebabCase(name))) {
      throw new Error(`${label} cannot define the option "${name}": --${toKebabCase(name)} is a global flag`);
    }
    if (definition.alias !== undefined && RESERVED_ALIASES.has(definition.alias)) {
      throw new Error(`${label} cannot give "${name}" the alias -${definition.alias}: it belongs to a global flag`);
    }
  }

  const flags = Object.keys(command.args).map(toKebabCase);
  const duplicateFlag = findDuplicate(flags);
  if (duplicateFlag !== undefined) throw new Error(`${label} has more than one option named --${duplicateFlag}`);

  const aliases = Object.values(command.args).flatMap((definition) => definition.alias ?? []);
  const malformedAlias = aliases.find((alias) => !ALIAS_PATTERN.test(alias));
  if (malformedAlias !== undefined) {
    throw new Error(`${label} uses the alias "${malformedAlias}": an alias is one letter or digit`);
  }
  const shadowed = aliases.find((alias) => flags.includes(alias));
  if (shadowed !== undefined) throw new Error(`${label} uses the alias -${shadowed}, which is also an option's name`);
  const duplicateAlias = findDuplicate(aliases);
  if (duplicateAlias !== undefined) throw new Error(`${label} uses the alias -${duplicateAlias} more than once`);

  const positionals = Object.keys(command.positionals);
  const variadic = positionals.find((name) => command.positionals[name]?.variadic);
  if (variadic !== undefined && variadic !== positionals.at(-1)) {
    throw new Error(`${label} declares the variadic positional "${variadic}" before other positionals`);
  }
  if (command.passthrough && (!command.run || variadic === undefined)) {
    throw new Error(`${label} uses passthrough, which needs run and a variadic last positional`);
  }

  validateSiblings(label, command.subcommands);
}

function findDuplicate(values: readonly string[]): string | undefined {
  return values.find((value, index) => values.indexOf(value) !== index);
}
