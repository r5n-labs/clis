import { AbstractCLI, type ConfigManager, color, Exit, log } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  AlertsCommand,
  DoctorCommand,
  DriverCommand,
  GuardCommand,
  HostBudgetCommand,
  HostCommand,
  ImageCommand,
  LegacyCommand,
  MigrateCommand,
  NetCommand,
  PoolCommand,
  PruneCommand,
  ServeCommand,
  ServiceCommand,
  ToolchainCommand,
} from "./commands";
import { configFailure, loadConfig } from "./config/load";
import { CLI_BIN } from "./constants";
import { HOME_ARG, HOME_ENV, HOME_FLAG, resolveHome } from "./home";
import { movedCommandFailure } from "./legacy/deprecation";
import { ignoredWorkingDirectoryHome, requestedCommand, requestKind } from "./startup";
import type { HydraConfig } from "./types";

class HydraCLI extends AbstractCLI {
  constructor(config: ConfigManager<HydraConfig>, clearOnStart: boolean) {
    super(config, {
      bin: CLI_BIN,
      clearOnStart,
      description: "Run each GitHub Actions job in a fresh guest on this machine.",
      exitLabel: "Exit",
      goodbyeMessage: "Heads down.",
      name: "HYDRA",
      promptMessage: "What do you need?",
      version,
    });
  }

  init() {
    this.globalArgs.home = HOME_ARG;
    this.registerCommands([
      new PoolCommand(),
      new ServeCommand(),
      new DriverCommand(),
      new ImageCommand(),
      new GuardCommand(),
      new AlertsCommand(),
      new HostCommand(),
      new HostBudgetCommand(),
      new NetCommand(),
      new ToolchainCommand(),
      new ServiceCommand(),
      new PruneCommand(),
      new DoctorCommand(),
      new MigrateCommand(),
      new LegacyCommand(),
    ]);
  }
}

function warnAboutIgnoredHome(home: string, other: string): void {
  log.warn(color.yellow(`Ignoring ${other}: Hydra keeps its state in ${home}`));
  log.info(color.dim(`To manage that fleet, pass ${HOME_FLAG} ${other} or set ${HOME_ENV}=${other}`));
}

function exitOnStartupError(error: unknown): never {
  if (error instanceof Exit) {
    log.warn(color.yellow(error.message));
    if (error.hint) log.info(color.dim(error.hint));
    process.exit(error.exitCode);
  }
  log.error(color.red(error instanceof Error ? error.message : String(error)));
  process.exit(1);
}

async function main(): Promise<void> {
  const resolution = resolveHome(process.argv.slice(2), process.env);
  const moved = movedCommandFailure(requestedCommand(resolution.argv));
  if (moved) throw moved;
  const kind = requestKind(resolution.argv);
  const ignored = ignoredWorkingDirectoryHome(resolution, kind, process.cwd());
  const config = loadConfig(resolution.home);
  if (ignored) warnAboutIgnoredHome(resolution.home, ignored);
  const failure = kind === "read" || kind === "write" ? configFailure(config) : undefined;
  if (failure) throw failure;
  await new HydraCLI(config, ignored === undefined).run(resolution.argv);
}

main().catch(exitOnStartupError);
