import {
  type ArgDefinitions,
  type CommandContext,
  createCommandFactory,
  type PositionalDefinitions,
} from "@r5n/cli-core";
import type { HydraConfig } from "./types";

export const defineCommand = createCommandFactory<HydraConfig>();

export type HydraContext<
  TArgs extends ArgDefinitions = ArgDefinitions,
  TPositionals extends PositionalDefinitions = PositionalDefinitions,
> = CommandContext<HydraConfig, TArgs, TPositionals>;
