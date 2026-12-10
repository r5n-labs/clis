import { type Cli, defineCli, type RetiredCommand } from "@r5n/cli-core";
import { version } from "../package.json";
import { exportEnv, init, profiles, run } from "./commands";
import { CLI_BIN, CLI_DESCRIPTION, CLI_NAME } from "./constants";
import { suggestAtlasCommands } from "./services/suggestions";

const RETIRED: readonly RetiredCommand[] = [
  { path: "profiles list", replacement: `${CLI_BIN} profiles` },
  { path: "profiles show", replacement: `${CLI_BIN} profiles <profile>` },
];

export function createAtlasCli(): Cli {
  return defineCli({
    bin: CLI_BIN,
    commands: [init, profiles, run, exportEnv],
    description: CLI_DESCRIPTION,
    interactive: { clearOnStart: false },
    name: CLI_NAME,
    retired: RETIRED,
    suggest: suggestAtlasCommands,
    version,
  });
}
