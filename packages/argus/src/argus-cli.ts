import { homedir } from "node:os";
import { join } from "node:path";
import { type Cli, ConfigManager, defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import { check, config, init, report, run, verify } from "./commands";
import { ARGUS_DIR } from "./constants";
import type { CliState } from "./define-command";

export function createArgusCli(statePath = join(homedir(), ARGUS_DIR, "cli-state.json")): Cli {
  return defineCli({
    name: "Argus",
    bin: "argus",
    version,
    description: "Incremental, syntax-aware code reviews with decision models",
    config: new ConfigManager<CliState>(statePath, {}),
    commands: [init, config, check, run, report, verify],
    interactive: { clearOnStart: false },
  });
}
