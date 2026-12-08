import type { ConfigManager } from "../config-manager";
import type { ArgDefinition, InferArgs } from "./args";
import type { InferPositionals, PositionalDefinition } from "./positionals";

export const COMMAND_TIERS = ["primary", "advanced", "internal"] as const;

export type CommandTier = (typeof COMMAND_TIERS)[number];

export function isCommandTier(value: string): value is CommandTier {
  return COMMAND_TIERS.some((tier) => tier === value);
}

export type ArgDefinitions = Record<string, ArgDefinition>;
export type PositionalDefinitions = Record<string, PositionalDefinition>;

export type CliInfo = { name: string; bin: string; version?: string; description?: string };

export type Output = { readonly json: boolean; result<T>(data: T, render?: (data: T) => string): void };

export type CommandContext<
  TConfig extends object = object,
  TArgs extends ArgDefinitions = ArgDefinitions,
  TPositionals extends PositionalDefinitions = PositionalDefinitions,
> = {
  cli: CliInfo;
  config: ConfigManager<TConfig>;
  args: InferArgs<TArgs>;
  positionals: InferPositionals<TPositionals>;
  interactive: boolean;
  json: boolean;
  output: Output;
};

export type RunResult = Promise<void> | Promise<number | undefined>;

export type CommandDefinition<
  TConfig extends object,
  TArgs extends ArgDefinitions,
  TPositionals extends PositionalDefinitions,
> = {
  name: string;
  description: string;
  tier?: CommandTier;
  args?: TArgs;
  positionals?: TPositionals;
  subcommands?: readonly Command<TConfig>[];
  run?: (ctx: CommandContext<TConfig, TArgs, TPositionals>) => RunResult;
  json?: boolean;
  prompts?: boolean;
  passthrough?: boolean;
  strict?: boolean;
  examples?: readonly string[];
};

type CommandFields = {
  readonly name: string;
  readonly description: string;
  readonly tier: CommandTier;
  readonly args: ArgDefinitions;
  readonly positionals: PositionalDefinitions;
  readonly json: boolean;
  readonly prompts: boolean;
  readonly passthrough: boolean;
  readonly strict: boolean;
  readonly examples: readonly string[];
};

export type CommandShape = CommandFields & { readonly subcommands: readonly CommandShape[]; readonly run?: unknown };

export type Command<
  TConfig extends object = object,
  TArgs extends ArgDefinitions = ArgDefinitions,
  TPositionals extends PositionalDefinitions = PositionalDefinitions,
> = CommandFields & {
  readonly subcommands: readonly Command<TConfig>[];
  run?(ctx: CommandContext<TConfig, TArgs, TPositionals>): RunResult;
};
