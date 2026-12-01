import { type Cli, type ConfigManager, defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  alerts,
  doctor,
  driver,
  guard,
  host,
  hostBudget,
  image,
  legacy,
  migrate,
  net,
  pool,
  prune,
  serve,
  service,
  toolchain,
} from "./commands";
import { CLI_BIN } from "./constants";
import { HOME_ENV, HOME_FLAG } from "./home";
import type { HydraConfig } from "./types";

const DESCRIPTION = `Run each GitHub Actions job in a fresh guest on this machine. ${HOME_FLAG} <absolute path> (or ${HOME_ENV}) selects the state directory, ~/.hydra by default.`;

export function createHydraCli(config: ConfigManager<HydraConfig>, clearOnStart: boolean): Cli {
  return defineCli({
    name: "HYDRA",
    bin: CLI_BIN,
    version,
    description: DESCRIPTION,
    config,
    commands: [
      pool,
      serve,
      driver,
      image,
      guard,
      alerts,
      host,
      hostBudget,
      net,
      toolchain,
      service,
      prune,
      doctor,
      migrate,
      legacy,
    ],
    interactive: { clearOnStart, exitLabel: "Exit", goodbyeMessage: "Heads down.", promptMessage: "What do you need?" },
  });
}
