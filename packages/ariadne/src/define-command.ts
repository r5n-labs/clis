import { createCommandFactory } from "@r5n/cli-core";

export type AriadneState = { updates?: "on" | "off" };

export const defineCommand = createCommandFactory<AriadneState>();
