import type { Command, CommandShape } from "../command";
import { SUCCESS_EXIT_CODE, UsageError } from "../exit";
import { formatJson, hasTerminal, writeStdout } from "../runtime";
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
import { helpRequest, leadingWords, locate, type Target, walkCommands } from "./command-path";
import { describeCli, describeCommand } from "./describe";
import { renderFailure } from "./failure";
import { COMMAND_GLOBAL_ARGS, GLOBAL_ARGS, HELP_COMMAND } from "./global-args";
import { formatCommandHelp, formatGlobalHelp, formatVersion } from "./help";
import { buildContext, createOutput, invoke } from "./invoke";
import { openMenu } from "./menu";
import { rejectRetired } from "./retired";
import { collectSuggestions } from "./suggest";
import type { CliRuntime } from "./types";

const END_OF_OPTIONS = "--";
const JSON_FLAG = /^(?:--json(?:=true)?|-[^-=]*j[^-=]*(?:=true)?)$/;

export type Outcome = { code: number; exitNow: boolean };

export type Scope = { options: string[]; operands: string[] };

const DONE: Outcome = { code: SUCCESS_EXIT_CODE, exitNow: false };

export async function execute<TConfig extends object>(cli: CliRuntime<TConfig>, scope: Scope): Promise<Outcome> {
  try {
    return await route(cli, scope);
  } catch (error) {
    return failed(error, requestsJson(scope));
  }
}

function failed(error: unknown, json: boolean): Outcome {
  return { code: renderFailure(error, { json }), exitNow: true };
}

export function optionScope(commands: readonly CommandShape[], argv: readonly string[]): Scope {
  const { command: name, restArgs } = locateCommand(argv, GLOBAL_ARGS);
  const walk = name === undefined || name === HELP_COMMAND ? undefined : walkCommands(commands, name, restArgs);
  const command = walk?.unknown === undefined ? walk?.command : undefined;
  if (!walk || !command?.passthrough) return { operands: [], options: [...argv] };

  const start = operandIndex(walk.tokens, { ...command.args, ...COMMAND_GLOBAL_ARGS });
  const operands = start < 0 ? [] : walk.tokens.slice(start);
  return { operands, options: argv.slice(0, argv.length - operands.length) };
}

async function route<TConfig extends object>(cli: CliRuntime<TConfig>, { options, operands }: Scope): Promise<Outcome> {
  const { command: name, flags, restArgs } = parseGlobalArgs(options, GLOBAL_ARGS, COMMAND_GLOBAL_ARGS);
  const json = flags.json === true;

  if (name === undefined) {
    if (flags.interactive && !flags.help && !flags.version) return { code: await openMenu(cli, json), exitNow: true };
    if (flags.version && !flags.help) return written(versionDocument(cli, json));
    return globalHelp(cli, json, false);
  }
  const misplaced = flags.interactive ? "--interactive" : flags.version ? "--version" : undefined;
  if (misplaced)
    throw new UsageError(
      `${misplaced} cannot be combined with a command`,
      `Run "${cli.info.bin} ${misplaced}" on its own.`,
    );
  if (name === HELP_COMMAND) return helpFor(cli, restArgs, json);

  rejectRetired(cli.info.bin, cli.retired, [name, ...leadingWords(restArgs)]);
  const target = resolve(cli, name, restArgs);
  if (flags.help) return written(commandHelp(cli, target, json, false));
  return runCommand(cli, target, operands, json);
}

export function requestsJson({ options }: Scope): boolean {
  const { before, restArgs } = locateCommand(options, GLOBAL_ARGS);
  return [before, restArgs].some((tokens) => optionTokens(tokens).some((token) => JSON_FLAG.test(token)));
}

function optionTokens(tokens: readonly string[]): readonly string[] {
  const end = tokens.indexOf(END_OF_OPTIONS);
  return end < 0 ? tokens : tokens.slice(0, end);
}

function written(text: string): Outcome {
  writeStdout(text);
  return DONE;
}

function versionDocument<TConfig extends object>({ info }: CliRuntime<TConfig>, json: boolean): string {
  return json ? formatJson({ name: info.name, bin: info.bin, version: info.version }) : `${formatVersion(info)}\n`;
}

async function globalHelp<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  json: boolean,
  all: boolean,
): Promise<Outcome> {
  const suggestions = await collectSuggestions(cli);
  writeStdout(
    json
      ? formatJson(describeCli(cli.info, cli.commands, suggestions, cli.retired))
      : `${formatGlobalHelp(cli.info, cli.commands, suggestions, all)}\n`,
  );
  return { code: SUCCESS_EXIT_CODE, exitNow: cli.suggest !== undefined };
}

function commandHelp<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  { command, path }: Target<CommandShape>,
  json: boolean,
  all: boolean,
): string {
  if (json) return formatJson(describeCommand(command, path));
  return `${formatCommandHelp(command, path, { all, bin: cli.info.bin })}\n`;
}

async function helpFor<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  tokens: string[],
  json: boolean,
): Promise<Outcome> {
  const { all, words } = helpRequest(tokens, `Run "${cli.info.bin} ${HELP_COMMAND} [command]" for usage.`);
  const [name, ...rest] = words;
  if (name === undefined) return globalHelp(cli, json, all);

  rejectRetired(cli.info.bin, cli.retired, words);
  return written(commandHelp(cli, resolve(cli, name, rest), json, all));
}

function resolve<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  name: string,
  tokens: string[],
): Target<Command<TConfig>> {
  const target = locate(cli.commands, cli.info.bin, name, tokens);
  if (target instanceof UsageError) throw target;
  return target;
}

async function runCommand<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  { command, path, tokens }: Target<Command<TConfig>>,
  operands: readonly string[],
  json: boolean,
): Promise<Outcome> {
  const hint = `Run "${path} --help" for usage.`;
  const definitions = { ...command.args, ...COMMAND_GLOBAL_ARGS };
  const offered = command.json ? definitions : { ...command.args, help: COMMAND_GLOBAL_ARGS.help };
  const parsed = parseCommandArgs(tokens, definitions);
  const { args } = parsed;
  const rawPositionals = [...parsed.rawPositionals, ...operands];
  if (command.strict) validateKnownArgs(args, definitions, hint, tokens, offered);
  if (json && !command.json) throw new UsageError(`${path} does not support --json`, hint);
  const surplus = command.strict ? surplusPositional(rawPositionals, command.positionals) : undefined;
  if (surplus !== undefined) throw new UsageError(`Unexpected argument: ${surplus}`, hint);
  if (!command.run) {
    return written(commandHelp(cli, { command, path, tokens }, json, false));
  }

  const positionals = mapPositionals(rawPositionals, command.positionals);
  const missing = validatePositionals(positionals, command.positionals);
  if (missing) throw new UsageError(missing, hint);

  const interactive = command.prompts && rawPositionals.length === 0 && hasTerminal() && !json;
  const input = { args: declaredArgs(args, command.args), interactive, json, positionals };
  const output = createOutput(json);
  try {
    return { code: await invoke(command, path, buildContext(cli, input, output), output), exitNow: false };
  } catch (error) {
    return failed(error, json && !output.emitted());
  }
}
