import type { ConfigManager } from "../config-manager";
import type { ArgDefinition, InferArgs } from "./args";
import type { InferPositionals, PositionalDefinition } from "./positionals";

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

export type CommandShape = {
  readonly name: string;
  readonly description: string;
  readonly args: ArgDefinitions;
  readonly positionals: PositionalDefinitions;
  readonly subcommands: readonly CommandShape[];
  readonly json: boolean;
  readonly prompts: boolean;
  readonly passthrough: boolean;
  readonly strict: boolean;
  readonly examples: readonly string[];
  readonly run?: unknown;
};

export type Command<
  TConfig extends object = object,
  TArgs extends ArgDefinitions = ArgDefinitions,
  TPositionals extends PositionalDefinitions = PositionalDefinitions,
> = {
  readonly name: string;
  readonly description: string;
  readonly args: ArgDefinitions;
  readonly positionals: PositionalDefinitions;
  readonly subcommands: readonly Command<TConfig>[];
  readonly json: boolean;
  readonly prompts: boolean;
  readonly passthrough: boolean;
  readonly strict: boolean;
  readonly examples: readonly string[];
  run?(ctx: CommandContext<TConfig, TArgs, TPositionals>): RunResult;
};
