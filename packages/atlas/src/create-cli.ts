import { type Cli, defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import { exportEnv, init, profiles, run } from "./commands";
import { CLI_BIN, CLI_DESCRIPTION, CLI_NAME } from "./constants";

export function createAtlasCli(): Cli {
  return defineCli({
    bin: CLI_BIN,
    commands: [init, profiles, run, exportEnv],
    description: CLI_DESCRIPTION,
    interactive: { clearOnStart: false },
    name: CLI_NAME,
    version,
  });
}
