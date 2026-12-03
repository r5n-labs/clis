import type { CliInfo, Command } from "../command";
import type { ConfigManager } from "../config-manager";

export type InteractiveOptions = {
  promptMessage?: string;
  exitLabel?: string;
  exitHint?: string;
  goodbyeMessage?: string;
  clearOnStart?: boolean;
};

type StateOption<TConfig extends object> =
  Record<string, never> extends TConfig ? { config?: ConfigManager<TConfig> } : { config: ConfigManager<TConfig> };

export type CliDefinition<TConfig extends object> = {
  name: string;
  bin?: string;
  version?: string;
  description?: string;
  commands: readonly Command<TConfig>[];
  interactive?: InteractiveOptions;
} & StateOption<TConfig>;

export type Cli = { run(argv?: readonly string[]): Promise<number>; main(argv?: readonly string[]): Promise<void> };

export type CliRuntime<TConfig extends object> = {
  info: CliInfo;
  config: ConfigManager<TConfig>;
  commands: readonly Command<TConfig>[];
  interactive: Required<InteractiveOptions>;
};
