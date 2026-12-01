import type { Command, CommandShape } from "../command";
import { SUCCESS_EXIT_CODE, UsageError } from "../exit";
import { formatJson, hasTerminal, writeStdout } from "../runtime";
import { unknownCommand } from "../util/misc";
import {
  declaredArgs,
  locateCommand,
  mapPositionals,
  operandIndex,
  parseCommandArgs,
  parseGlobalArgs,
  surplusPositional,
  validateKnownArgs,
  validatePositionals,
} from "../util/mri-utils";
import { describeCli, describeCommand } from "./describe";
import { renderFailure } from "./failure";
import { COMMAND_GLOBAL_ARGS, GLOBAL_ARGS, HELP_COMMAND } from "./global-args";
import { formatCommandHelp, formatGlobalHelp, formatVersion } from "./help";
import { buildContext, createOutput, invoke } from "./invoke";
import { openMenu } from "./menu";
import type { CliRuntime } from "./types";

const END_OF_OPTIONS = "--";
const JSON_FLAG = /^(?:--json(?:=true)?|-[^-=]*j[^-=]*(?:=true)?)$/;
const GROUP_LEVEL_FLAG = /^(?:--no-(?:help|json)|(?:--(?:help|json)|-[hj]+)(?:=(?:true|false))?)$/;

export type Outcome = { code: number; menu: boolean };

type Target<TConfig extends object> = { command: Command<TConfig>; path: string; tokens: string[] };

export type Scope = { options: string[]; operands: string[] };

export async function execute<TConfig extends object>(cli: CliRuntime<TConfig>, scope: Scope): Promise<Outcome> {
  try {
    return await route(cli, scope);
  } catch (error) {
    return { code: renderFailure(error, { json: requestsJson(scope) }), menu: false };
  }
}

export function optionScope<TConfig extends object>(cli: CliRuntime<TConfig>, argv: readonly string[]): Scope {
  const { command: name, restArgs } = locateCommand(argv, GLOBAL_ARGS);
  const target = name === undefined || name === HELP_COMMAND ? undefined : find(cli, name, restArgs);
  if (!target || target instanceof UsageError || !target.command.passthrough)
    return { operands: [], options: [...argv] };

  const start = operandIndex(target.tokens, { ...target.command.args, ...COMMAND_GLOBAL_ARGS });
  const operands = start < 0 ? [] : target.tokens.slice(start);
  return { operands, options: argv.slice(0, argv.length - operands.length) };
}

async function route<TConfig extends object>(cli: CliRuntime<TConfig>, { options, operands }: Scope): Promise<Outcome> {
  const { command: name, flags, restArgs } = parseGlobalArgs(options, GLOBAL_ARGS, COMMAND_GLOBAL_ARGS);
  const json = flags.json === true;
  const done = { code: SUCCESS_EXIT_CODE, menu: false };

  if (name === undefined) {
    if (flags.interactive && !flags.help && !flags.version) return { code: await openMenu(cli, json), menu: true };
    writeStdout(flags.version && !flags.help ? versionDocument(cli, json) : globalHelp(cli, json));
    return done;
  }
  const misplaced = flags.interactive ? "--interactive" : flags.version ? "--version" : undefined;
  if (misplaced)
    throw new UsageError(
      `${misplaced} cannot be combined with a command`,
      `Run "${cli.info.bin} ${misplaced}" on its own.`,
    );
  if (name === HELP_COMMAND) {
    writeStdout(helpFor(cli, restArgs, json));
    return done;
  }

  const target = resolve(cli, name, restArgs);
  if (flags.help) {
    writeStdout(commandHelp(target.command, target.path, json));
    return done;
  }
  return { code: await runCommand(cli, target, operands, json), menu: false };
}

export function requestsJson({ options }: Scope): boolean {
  const { before, restArgs } = locateCommand(options, GLOBAL_ARGS);
  return [before, restArgs].some((tokens) => optionTokens(tokens).some((token) => JSON_FLAG.test(token)));
}

function optionTokens(tokens: readonly string[]): readonly string[] {
  const end = tokens.indexOf(END_OF_OPTIONS);
  return end < 0 ? tokens : tokens.slice(0, end);
}

function versionDocument<TConfig extends object>({ info }: CliRuntime<TConfig>, json: boolean): string {
  return json ? formatJson({ name: info.name, bin: info.bin, version: info.version }) : `${formatVersion(info)}\n`;
}

function globalHelp<TConfig extends object>(cli: CliRuntime<TConfig>, json: boolean): string {
  return json ? formatJson(describeCli(cli.info, cli.commands)) : `${formatGlobalHelp(cli.info, cli.commands)}\n`;
}

function commandHelp(command: CommandShape, path: string, json: boolean): string {
  return json ? formatJson(describeCommand(command, path)) : `${formatCommandHelp(command, path)}\n`;
}

function helpFor<TConfig extends object>(cli: CliRuntime<TConfig>, tokens: string[], json: boolean): string {
  const { args, rawPositionals } = parseCommandArgs(tokens, COMMAND_GLOBAL_ARGS);
  validateKnownArgs(args, COMMAND_GLOBAL_ARGS, `Run "${cli.info.bin} ${HELP_COMMAND} [command]" for usage.`, tokens);
  if (rawPositionals.length === 0) return globalHelp(cli, json);

  const { command, path } = lookup(cli.commands, rawPositionals, cli.info.bin);
  return commandHelp(command, path, json);
}

function lookup(
  commands: readonly CommandShape[],
  names: readonly string[],
  parentPath: string,
): { command: CommandShape; path: string } {
  const [name = "", ...rest] = names;
  const command = commands.find((candidate) => candidate.name === name);
  if (!command) throw unknownCommand(name, commandNames(commands), parentPath);

  const path = `${parentPath} ${name}`;
  return rest.length === 0 ? { command, path } : lookup(command.subcommands, rest, path);
}

function commandNames(commands: readonly CommandShape[]): string[] {
  return commands.map((command) => command.name);
}

function resolve<TConfig extends object>(cli: CliRuntime<TConfig>, name: string, tokens: string[]): Target<TConfig> {
  const target = find(cli, name, tokens);
  if (target instanceof UsageError) throw target;
  return target;
}

function find<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  name: string,
  tokens: string[],
): Target<TConfig> | UsageError {
  const command = cli.commands.find((candidate) => candidate.name === name);
  if (!command) return unknownCommand(name, commandNames(cli.commands), cli.info.bin);
  return descend({ command, path: `${cli.info.bin} ${name}`, tokens });
}

function descend<TConfig extends object>(target: Target<TConfig>): Target<TConfig> | UsageError {
  const { command, path, tokens } = target;
  if (command.subcommands.length === 0) return target;

  const index = tokens.findIndex((token) => !GROUP_LEVEL_FLAG.test(token));
  const next = tokens[index];
  if (next === undefined || next.startsWith("-")) return target;

  const subcommand = command.subcommands.find((candidate) => candidate.name === next);
  if (subcommand) return descend({ command: subcommand, path: `${path} ${next}`, tokens: tokens.toSpliced(index, 1) });
  if (command.run && Object.keys(command.positionals).length > 0) return target;
  return unknownCommand(next, commandNames(command.subcommands), path);
}

async function runCommand<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  { command, path, tokens }: Target<TConfig>,
  operands: readonly string[],
  json: boolean,
): Promise<number> {
  const hint = `Run "${path} --help" for usage.`;
  const definitions = { ...command.args, ...COMMAND_GLOBAL_ARGS };
  const parsed = parseCommandArgs(tokens, definitions);
  const { args } = parsed;
  const rawPositionals = [...parsed.rawPositionals, ...operands];
  if (command.strict) validateKnownArgs(args, definitions, hint, tokens);
  if (json && !command.json) throw new UsageError(`${path} does not support --json`, hint);
  const surplus = command.strict ? surplusPositional(rawPositionals, command.positionals) : undefined;
  if (surplus !== undefined) throw new UsageError(`Unexpected argument: ${surplus}`, hint);
  if (!command.run) {
    writeStdout(commandHelp(command, path, json));
    return SUCCESS_EXIT_CODE;
  }

  const positionals = mapPositionals(rawPositionals, command.positionals);
  const missing = validatePositionals(positionals, command.positionals);
  if (missing) throw new UsageError(missing, hint);

  const interactive = command.prompts && rawPositionals.length === 0 && hasTerminal() && !json;
  const input = { args: declaredArgs(args, command.args), interactive, json, positionals };
  const output = createOutput(json);
  try {
    return await invoke(command, path, buildContext(cli, input, output), output);
  } catch (error) {
    return renderFailure(error, { json: json && !output.emitted() });
  }
}
