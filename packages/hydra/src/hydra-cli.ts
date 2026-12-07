import { type Cli, type ConfigManager, defineCli } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  alerts,
  cleanup,
  create,
  doctor,
  init,
  logs,
  profile,
  reconcile,
  remove,
  service,
  start,
  status,
  stop,
  supervise,
  update,
} from "./commands";
import { CLI_BIN } from "./constants";
import { HOME_ENV, HOME_FLAG } from "./home";
import type { HydraConfig } from "./types";

const DESCRIPTION = `Run a fleet of self-hosted CI runners on this machine. ${HOME_FLAG} <absolute path> (or ${HOME_ENV}) selects the state directory, ~/.hydra by default.`;

export function createHydraCli(config: ConfigManager<HydraConfig>, clearOnStart: boolean): Cli {
  return defineCli({
    name: "HYDRA",
    bin: CLI_BIN,
    version,
    description: DESCRIPTION,
    config,
    commands: [
      init,
      create,
      start,
      stop,
      status,
      logs,
      update,
      reconcile,
      cleanup,
      remove,
      profile,
      supervise,
      service,
      alerts,
      doctor,
    ],
    interactive: { clearOnStart, exitLabel: "Exit", goodbyeMessage: "Heads down.", promptMessage: "What do you need?" },
  });
}
