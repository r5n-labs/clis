import { createCommandFactory } from "@r5n/cli-core";
import type { AtlasCliState } from "./types";

export const defineCommand = createCommandFactory<AtlasCliState>();
