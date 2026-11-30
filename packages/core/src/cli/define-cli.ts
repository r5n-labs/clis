import { validateSiblings } from "../command";
import { SUCCESS_EXIT_CODE } from "../exit";
import { finishOutput, guardStdout } from "../runtime";
import { HELP_COMMAND } from "./global-args";
import { execute } from "./route";
import type { Cli, CliDefinition, CliRuntime, InteractiveOptions } from "./types";

const DEFAULT_INTERACTIVE: Required<InteractiveOptions> = {
  clearOnStart: true,
  exitHint: "Close the CLI",
  exitLabel: "Exit",
  goodbyeMessage: "Goodbye!",
  promptMessage: "What would you like to do?",
};

export function defineCli<TConfig extends object>(definition: CliDefinition<TConfig>): Cli {
  const owner = `CLI "${definition.name}"`;
  validateSiblings(owner, definition.commands);
  if (definition.commands.some((command) => command.name === HELP_COMMAND)) {
    throw new Error(`${owner} cannot define a command named "${HELP_COMMAND}": the framework provides it`);
  }

  const cli: CliRuntime<TConfig> = {
    commands: definition.commands,
    config: definition.config,
    info: {
      bin: definition.bin ?? definition.name,
      description: definition.description,
      name: definition.name,
      version: definition.version,
    },
    interactive: { ...DEFAULT_INTERACTIVE, ...definition.interactive },
  };

  return {
    async main(argv = process.argv.slice(2)) {
      guardStdout();
      const outcome = await execute(cli, argv);
      if (outcome.code === SUCCESS_EXIT_CODE && !outcome.menu) return;
      await finishOutput();
      process.exit(outcome.code);
    },
    async run(argv = process.argv.slice(2)) {
      return (await execute(cli, argv)).code;
    },
  };
}
