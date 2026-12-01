import { join } from "node:path";
import { type Cli, ConfigManager, defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import { exportEnv, init, profiles, run } from "./commands";
import { ATLAS_DIR, CLI_BIN, CLI_DESCRIPTION, CLI_NAME, CLI_STATE_FILE } from "./constants";
import type { AtlasCliState } from "./types";
import { homeDirectory } from "./utils";

export function createAtlasCli(
  config = new ConfigManager<AtlasCliState>(join(homeDirectory(), ATLAS_DIR, CLI_STATE_FILE), {}),
): Cli {
  return defineCli({
    bin: CLI_BIN,
    commands: [init, profiles, run, exportEnv],
    config,
    description: CLI_DESCRIPTION,
    interactive: { clearOnStart: false },
    name: CLI_NAME,
    version,
  });
}
