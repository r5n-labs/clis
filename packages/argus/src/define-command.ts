import { type CommandContext, createCommandFactory } from "@r5n/cli-core";

export type CliState = Record<string, never>;
export const defineCommand = createCommandFactory<CliState>();
export type ArgusContext = CommandContext<CliState>;
