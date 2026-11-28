import { AbstractCLI, type ConfigManager, color, Exit, log } from "@r5n/cli-core";
import { version } from "../package.json";
import {
  CleanupCommand,
  CreateCommand,
  DoctorCommand,
  InitCommand,
  LogsCommand,
  ProfileCommand,
  RemoveCommand,
  StartCommand,
  StatusCommand,
  StopCommand,
  UpdateCommand,
} from "./commands";
import { loadConfig } from "./config/load";
import { CLI_BIN } from "./constants";
import { HOME_ENV, HOME_FLAG, resolveHome, workingDirectoryHome } from "./home";
import type { HydraConfig } from "./types";

class HydraCLI extends AbstractCLI {
  constructor(config: ConfigManager<HydraConfig>) {
    super(config, {
      bin: CLI_BIN,
      clearOnStart: true,
      description: "Manage GitHub Actions runners on this machine.",
      exitLabel: "Exit",
      goodbyeMessage: "Heads down.",
      name: "HYDRA",
      promptMessage: "What do you need?",
      version,
    });
  }

  init() {
    this.globalArgs.home = {
      description: "Use this state directory (absolute path)",
      displayDefault: `${HOME_ENV} or ~/.hydra`,
      type: "string",
    };
    this.registerCommands([
      new InitCommand(),
      new CreateCommand(),
      new StartCommand(),
      new StopCommand(),
      new StatusCommand(),
      new LogsCommand(),
      new DoctorCommand(),
      new CleanupCommand(),
      new RemoveCommand(),
      new UpdateCommand(),
      new ProfileCommand(),
    ]);
  }
}

function warnAboutWorkingDirectoryHome(home: string): void {
  const other = workingDirectoryHome(home, process.cwd());
  if (!other) return;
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
  const { argv, home } = resolveHome(process.argv.slice(2), process.env);
  warnAboutWorkingDirectoryHome(home);
  await new HydraCLI(loadConfig(home)).run(argv);
}

main().catch(exitOnStartupError);
