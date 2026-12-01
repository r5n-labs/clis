import { Cancel } from "../cancel";
import type { Command } from "../command";
import { Exit, SUCCESS_EXIT_CODE, UsageError } from "../exit";
import { intro, outro, select } from "../prompts";
import { hasTerminal } from "../runtime";
import { color } from "../util/color";
import { declaredArgs, mapPositionals, parseCommandArgs, validatePositionals } from "../util/mri-utils";
import { renderFailure } from "./failure";
import { buildContext, createOutput, invoke } from "./invoke";
import type { CliRuntime } from "./types";

const EXIT_MENU_VALUE = "__exit__";
const RUN_MENU_VALUE = "__run__";
const BACK_LABEL = "Back";
const BACK_HINT = "Return to previous menu";

type MenuLevel<TConfig extends object> = {
  commands: readonly Command<TConfig>[];
  owner?: Command<TConfig>;
  message: string;
  path: string;
  root: boolean;
};

type Selections = Map<string, string>;

export async function openMenu<TConfig extends object>(cli: CliRuntime<TConfig>, json: boolean): Promise<number> {
  if (json) {
    throw new UsageError("Interactive mode cannot be combined with --json", "Pass a command and its arguments instead");
  }
  if (!hasTerminal()) {
    throw new UsageError(
      "Interactive mode requires a terminal",
      "Pass a command and its arguments to run non-interactively",
    );
  }

  if (cli.interactive.clearOnStart) console.clear();
  const version = cli.info.version ? ` v${cli.info.version}` : "";
  intro(color.bgCyan(color.black(` ${cli.info.name}${version} `)));

  const root = { commands: cli.commands, message: cli.interactive.promptMessage, path: cli.info.bin, root: true };
  await showMenu(cli, new Map(), root);
  outro(cli.interactive.goodbyeMessage);
  return SUCCESS_EXIT_CODE;
}

async function showMenu<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  selections: Selections,
  level: MenuLevel<TConfig>,
): Promise<void> {
  while (true) {
    const choice = await choose(cli, selections, level);
    if (choice === undefined) return;

    selections.set(level.path, choice);
    if (choice === RUN_MENU_VALUE && level.owner) {
      await runSafely(cli, level.owner, level.path);
      continue;
    }
    const command = level.commands.find((candidate) => candidate.name === choice);
    if (command) await openCommand(cli, selections, command, `${level.path} ${choice}`);
  }
}

async function choose<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  selections: Selections,
  level: MenuLevel<TConfig>,
): Promise<string | undefined> {
  const leave = level.root
    ? { hint: cli.interactive.exitHint, label: cli.interactive.exitLabel, value: EXIT_MENU_VALUE }
    : { hint: BACK_HINT, label: BACK_LABEL, value: EXIT_MENU_VALUE };

  try {
    const choice = await select({
      initialValue: selections.get(level.path),
      message: level.message,
      options: [
        ...(level.owner ? [{ hint: level.owner.description, label: level.owner.name, value: RUN_MENU_VALUE }] : []),
        ...level.commands.map((command) => ({ hint: command.description, label: command.name, value: command.name })),
        leave,
      ],
    });
    return choice === EXIT_MENU_VALUE ? undefined : choice;
  } catch (error) {
    if (error instanceof Cancel) return undefined;
    throw error;
  }
}

async function openCommand<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  selections: Selections,
  command: Command<TConfig>,
  path: string,
): Promise<void> {
  if (command.subcommands.length === 0) return runSafely(cli, command, path);

  return showMenu(cli, selections, {
    commands: command.subcommands,
    message: `${command.name}:`,
    path,
    root: false,
    ...(command.run ? { owner: command } : {}),
  });
}

async function runSafely<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  command: Command<TConfig>,
  path: string,
): Promise<void> {
  try {
    await runFromMenu(cli, command, path);
  } catch (error) {
    if (error instanceof Cancel) return;
    if (!(error instanceof Exit)) throw error;
    renderFailure(error, { json: false });
  }
}

async function runFromMenu<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  command: Command<TConfig>,
  path: string,
): Promise<void> {
  const { args } = parseCommandArgs([], command.args);
  const positionals = mapPositionals([], command.positionals);
  const missing = command.prompts ? null : validatePositionals(positionals, command.positionals);
  if (missing) throw new UsageError(missing, `Run "${path} --help" for usage.`);

  const output = createOutput(false);
  const input = { args: declaredArgs(args, command.args), interactive: command.prompts, json: false, positionals };
  await invoke(command, path, buildContext(cli, input, output), output);
}
