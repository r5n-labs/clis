import { type Cli, type ConfigManager, defineCli, type RetiredCommand } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  alerts,
  cleanup,
  doctor,
  init,
  logs,
  profile,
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
import { homeSuggestions, readHomeSnapshot } from "./suggestions";
import type { HydraConfig } from "./types";

const DESCRIPTION = `Run a fleet of self-hosted CI runners on this machine. ${HOME_FLAG} <absolute path> (or ${HOME_ENV}) selects the state directory, ~/.hydra by default.`;

export const HYDRA_COMMANDS = [
  init,
  start,
  stop,
  status,
  logs,
  update,
  remove,
  cleanup,
  profile,
  service,
  alerts,
  doctor,
  supervise,
] as const;

export const RETIRED_COMMANDS: readonly RetiredCommand[] = [
  { path: "create", replacement: "hydra start --create" },
  { path: "reconcile", replacement: "hydra cleanup --registrations" },
  { path: "service status", replacement: "hydra service" },
  { path: "service print", replacement: "hydra service install --dry-run" },
  { path: "profile list", replacement: "hydra profile" },
  { path: "profile default", replacement: "hydra profile <name> --default" },
  { path: "profile remove", replacement: "hydra profile <name> --remove" },
  { path: "alerts set", replacement: "hydra alerts <discord|command>" },
  { path: "alerts test", replacement: "hydra alerts --test" },
];

export function createHydraCli(config: ConfigManager<HydraConfig>, clearOnStart: boolean): Cli {
  return defineCli({
    name: "HYDRA",
    bin: CLI_BIN,
    version,
    description: DESCRIPTION,
    config,
    commands: HYDRA_COMMANDS,
    retired: RETIRED_COMMANDS,
    suggest: ({ config, cwd }) => homeSuggestions(readHomeSnapshot(config, cwd)),
    interactive: { clearOnStart, exitLabel: "Exit", goodbyeMessage: "Heads down.", promptMessage: "What do you need?" },
  });
}
