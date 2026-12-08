import type { CliInfo, Command } from "../command";
import type { ConfigManager } from "../config-manager";

export type InteractiveOptions = {
  promptMessage?: string;
  exitLabel?: string;
  exitHint?: string;
  goodbyeMessage?: string;
  clearOnStart?: boolean;
};

export type Suggestion = { command: string; reason: string };

export type SuggestContext<TConfig extends object> = { cli: CliInfo; config: ConfigManager<TConfig>; cwd: string };

export type SuggestHook<TConfig extends object> = (
  ctx: SuggestContext<TConfig>,
) => readonly Suggestion[] | Promise<readonly Suggestion[]>;

export type RetiredCommand = { path: string; replacement: string; hint?: string };

type StateOption<TConfig extends object> =
  Record<string, never> extends TConfig ? { config?: ConfigManager<TConfig> } : { config: ConfigManager<TConfig> };

export type CliDefinition<TConfig extends object> = {
  name: string;
  bin?: string;
  version?: string;
  description?: string;
  commands: readonly Command<TConfig>[];
  interactive?: InteractiveOptions;
  suggest?: SuggestHook<TConfig>;
  retired?: readonly RetiredCommand[];
} & StateOption<TConfig>;

export type Cli = { run(argv?: readonly string[]): Promise<number>; main(argv?: readonly string[]): Promise<void> };

export type CliRuntime<TConfig extends object> = {
  info: CliInfo;
  config: ConfigManager<TConfig>;
  commands: readonly Command<TConfig>[];
  interactive: Required<InteractiveOptions>;
  suggest: SuggestHook<TConfig> | undefined;
  retired: readonly RetiredCommand[];
};
