import { type Cli, type ConfigManager, defineCli } from "@r5n/cli-core";
import { version as packageVersion } from "../../package.json";
import { CLI_BIN } from "../constants";
import type { SisyphusConfig } from "../types";
import { actions } from "./actions";
import { check } from "./check";
import { createSisyphusConfig } from "./config";
import { init } from "./init";
import { migrate } from "./migrate";
import { pr } from "./pr";
import { roll } from "./roll";
import { stone } from "./stone";
import { version } from "./version";

export const sisyphusCommands = [actions, check, init, migrate, pr, roll, stone, version];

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
    version: packageVersion,
  });
}
