import { type CommandContext, createCommandFactory } from "@r5n/cli-core";

export type AriadneState = Record<string, never>;

export const defineCommand = createCommandFactory<AriadneState>();

export type AriadneContext = CommandContext<AriadneState>;
