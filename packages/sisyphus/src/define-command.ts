import { createCommandFactory } from "@r5n/cli-core";
import type { SisyphusConfig } from "./types";

export const defineCommand = createCommandFactory<SisyphusConfig>();
