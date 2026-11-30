import { AbstractCLI, type ConfigManager, color, Exit, log } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  AlertsCommand,
  CleanupCommand,
  CreateCommand,
  DoctorCommand,
  DriverCommand,
  GuardCommand,
  HostBudgetCommand,
  HostCommand,
  ImageCommand,
  InitCommand,
  LegacyCommand,
  LogsCommand,
  MigrateCommand,
  NetCommand,
  PoolCommand,
  ProfileCommand,
  PruneCommand,
  ReconcileCommand,
  RemoveCommand,
  ServeCommand,
  ServiceCommand,
  StartCommand,
  StatusCommand,
  StopCommand,
  ToolchainCommand,
  UpdateCommand,
} from "./commands";
import { configFailure, loadConfig } from "./config/load";
import { CLI_BIN } from "./constants";
import { HOME_ARG, HOME_ENV, HOME_FLAG, resolveHome } from "./home";
import { ignoredWorkingDirectoryHome, requestKind } from "./startup";
import type { HydraConfig } from "./types";

class HydraCLI extends AbstractCLI {
  constructor(config: ConfigManager<HydraConfig>, clearOnStart: boolean) {
    super(config, {
      bin: CLI_BIN,
      clearOnStart,
      description: "Manage GitHub Actions runners on this machine.",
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
      new InitCommand(),
      new CreateCommand(),
      new StartCommand(),
      new StopCommand(),
      new StatusCommand(),
      new ReconcileCommand(),
      new LogsCommand(),
      new DoctorCommand(),
      new DriverCommand(),
      new AlertsCommand(),
      new HostCommand(),
      new HostBudgetCommand(),
      new NetCommand(),
      new PoolCommand(),
      new GuardCommand(),
      new ServeCommand(),
      new ServiceCommand(),
      new ToolchainCommand(),
      new MigrateCommand(),
      new ImageCommand(),
      new PruneCommand(),
      new CleanupCommand(),
      new RemoveCommand(),
      new UpdateCommand(),
      new ProfileCommand(),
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
  const kind = requestKind(resolution.argv);
  const ignored = ignoredWorkingDirectoryHome(resolution, kind, process.cwd());
  const config = loadConfig(resolution.home);
  if (ignored) warnAboutIgnoredHome(resolution.home, ignored);
  const failure = kind === "read" || kind === "write" ? configFailure(config) : undefined;
  if (failure) throw failure;
  await new HydraCLI(config, ignored === undefined).run(resolution.argv);
}

main().catch(exitOnStartupError);
