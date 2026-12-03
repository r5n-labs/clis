import { homedir } from "node:os";
import { join } from "node:path";
import { validateSiblings } from "../command";
import { ConfigManager } from "../config-manager";
import { SUCCESS_EXIT_CODE } from "../exit";
import { guardOutput } from "../runtime";
import { HELP_COMMAND } from "./global-args";
import { superviseProcess } from "./process-lifecycle";
import { execute, optionScope, requestsJson } from "./route";
import type { Cli, CliDefinition, CliRuntime, InteractiveOptions } from "./types";

const STATE_FILE = "cli-state.json";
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

  const bin = definition.bin ?? definition.name;
  const cli: CliRuntime<TConfig> = {
    commands: definition.commands,
    config: definition.config ?? new ConfigManager(join(homedir(), `.${bin}`, STATE_FILE), {} as TConfig),
    info: { bin, description: definition.description, name: definition.name, version: definition.version },
    interactive: { ...DEFAULT_INTERACTIVE, ...definition.interactive },
  };

  return {
    async main(argv = process.argv.slice(2)) {
      guardOutput();
      const scope = optionScope(cli, argv);
      const lifecycle = superviseProcess({ json: requestsJson(scope) });
      const outcome = await execute(cli, scope);
      lifecycle.settle();
      if (outcome.code === SUCCESS_EXIT_CODE && !outcome.menu) return;
      await lifecycle.exit(outcome.code);
    },
    async run(argv = process.argv.slice(2)) {
      return (await execute(cli, optionScope(cli, argv))).code;
    },
  };
}
