import { Cancel } from "../cancel";
import type { Command } from "../command";
import { Exit, SUCCESS_EXIT_CODE, UsageError } from "../exit";
import { intro, note, outro, select } from "../prompts";
import { hasTerminal, releaseStdout } from "../runtime";
import { color } from "../util/color";
import { declaredArgs, mapPositionals, parseCommandArgs, validatePositionals } from "../util/mri-utils";
import { findCommand } from "./command-path";
import { renderFailure } from "./failure";
import { suggestionLines } from "./help";
import { buildContext, createOutput, invoke } from "./invoke";
import { collectSuggestions } from "./suggest";
import type { CliRuntime } from "./types";

const EXIT_MENU_VALUE = "__exit__";
const RUN_MENU_VALUE = "__run__";
const MORE_MENU_VALUE = "__more__";
const BACK_LABEL = "Back";
const BACK_HINT = "Return to previous menu";
const MORE_LABEL = "More commands";
const MORE_HINT = "Show advanced commands";
const SUGGESTED_TITLE = "Suggested";

type MenuLevel<TConfig extends object> = {
  commands: readonly Command<TConfig>[];
  advanced: boolean;
  owner?: Command<TConfig>;
  message: string;
  path: string;
  key: string;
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

  const { suggestions } = await collectSuggestions(cli);
  releaseStdout();
  if (cli.interactive.clearOnStart) console.clear();
  const version = cli.info.version ? ` v${cli.info.version}` : "";
  intro(color.bgCyan(color.black(` ${cli.info.name}${version} `)));
  if (suggestions.length > 0) note(suggestionLines(suggestions).join("\n"), SUGGESTED_TITLE);

  const { bin } = cli.info;
  const root = { advanced: false, commands: cli.commands, key: bin, message: cli.interactive.promptMessage, path: bin };
  await showMenu(cli, new Map(), { ...root, root: true });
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

    selections.set(level.key, choice);
    if (choice === RUN_MENU_VALUE && level.owner) {
      await runSafely(cli, level.owner, level.path);
      continue;
    }
    if (choice === MORE_MENU_VALUE) {
      const key = `${level.key} ${MORE_MENU_VALUE}`;
      await showMenu(cli, selections, { ...level, advanced: true, key, message: `${MORE_LABEL}:`, root: false });
      continue;
    }
    const command = findCommand(level.commands, choice);
    if (command) await openCommand(cli, selections, command, `${level.path} ${command.name}`);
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
  const owner = level.advanced ? undefined : level.owner;
  const listed = level.commands.filter((command) => command.tier === (level.advanced ? "advanced" : "primary"));
  const more = !level.advanced && level.commands.some((command) => command.tier === "advanced");

  try {
    const choice = await select({
      initialValue: selections.get(level.key),
      message: level.message,
      options: [
        ...(owner ? [{ hint: owner.description, label: owner.name, value: RUN_MENU_VALUE }] : []),
        ...listed.map((command) => ({ hint: command.description, label: command.name, value: command.name })),
        ...(more ? [{ hint: MORE_HINT, label: MORE_LABEL, value: MORE_MENU_VALUE }] : []),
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
    advanced: false,
    commands: command.subcommands,
    key: path,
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
