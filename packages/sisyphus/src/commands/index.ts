import { type Cli, type ConfigManager, defineCli } from "@r5n/cli-core";
import { version as packageVersion } from "../../package.json";
import { CLI_BIN } from "../constants";
import type { SisyphusConfig } from "../types";
import { check } from "./check";
import { createSisyphusConfig } from "./config";
import { init } from "./init";
import { SISYPHUS_RETIRED } from "./retired";
import { roll } from "./roll";
import { stone } from "./stone";
import { suggestNextCommands } from "./suggest";
import { version } from "./version";

export const sisyphusCommands = [check, init, roll, stone, version];

export function createSisyphusCli(config: ConfigManager<SisyphusConfig> = createSisyphusConfig()): Cli {
  return defineCli({
    bin: CLI_BIN,
    commands: sisyphusCommands,
    config,
    description: "Monorepo versioning and releases from reviewable stones",
    interactive: {
      clearOnStart: true,
      exitLabel: "Give Up",
      goodbyeMessage: "The boulder rolls back down...",
      promptMessage: "Choose your boulder:",
    },
    name: "SISYPHUS",
    retired: SISYPHUS_RETIRED,
    suggest: suggestNextCommands,
    version: packageVersion,
  });
}
