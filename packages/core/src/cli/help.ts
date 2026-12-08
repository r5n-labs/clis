import { stripVTControlCharacters } from "node:util";
import {
  type ArgDefinition,
  type CliInfo,
  COMMAND_TIERS,
  type CommandShape,
  type CommandTier,
  type PositionalDefinition,
} from "../command";
import { color } from "../util/color";
import { toKebabCase } from "../util/mri-utils";
import { EXIT_CODE_DESCRIPTIONS, GLOBAL_ARGS, HELP_COMMAND } from "./global-args";
import type { Suggestion } from "./types";

const COLUMN_GAP = 2;
const DEFAULT_VERSION = "0.0.0";
const ALIAS_COLUMN = " ".repeat("-x, ".length);
const HELP_ALL = `${HELP_COMMAND} --all`;
const TIER_HEADERS: Record<CommandTier, string> = {
  primary: "Commands:",
  advanced: "More commands:",
  internal: "Internal commands:",
};

const plain = (text: string) => text;

const c = {
  arg: color.magenta,
  cmd: color.cyan,
  default: color.bold,
  desc: plain,
  flag: color.green,
  header: (s: string) => color.bold(color.yellow(s)),
  hint: color.dim,
  name: (s: string) => color.bold(color.cyan(s)),
  placeholder: color.magenta,
};

type Row = [string, string];

export type HelpOptions = { all: boolean; bin: string };

export function formatVersion(cli: CliInfo): string {
  return `${c.name(cli.name)} ${c.hint(cli.version ?? DEFAULT_VERSION)}`;
}

export function formatGlobalHelp(
  cli: CliInfo,
  commands: readonly CommandShape[],
  suggestions: readonly Suggestion[],
  all: boolean,
): string {
  const title = `${c.name(cli.name)}${cli.version ? ` ${c.hint(`v${cli.version}`)}` : ""}`;

  return joinSections([
    [title, ...(cli.description ? [c.desc(cli.description)] : [])],
    section("Suggested:", suggestionLines(suggestions)),
    section("Usage:", [`  ${c.cmd(cli.bin)} ${c.placeholder("[command]")} ${c.placeholder("[options]")}`]),
    ...commandSections(commands, all),
    section("Options:", formatArgDefs(GLOBAL_ARGS)),
    section("Exit codes:", exitCodeRows()),
    [
      `${c.hint("Run")} ${c.cmd(`${cli.bin} <command> --help`)} ${c.hint("for command details.")}`,
      ...hiddenFooter(commands, all, `${cli.bin} ${HELP_ALL}`),
    ],
  ]);
}

export function suggestionLines(suggestions: readonly Suggestion[]): string[] {
  return formatColumns(suggestions.map(({ command, reason }) => [`  ${c.cmd(command)}`, c.desc(reason)]));
}

export function formatCommandHelp(command: CommandShape, path: string, { all, bin }: HelpOptions): string {
  const options = command.json ? { ...command.args, json: GLOBAL_ARGS.json } : command.args;
  const usage = [
    ...(command.subcommands.length > 0
      ? [`  ${c.cmd(path)} ${c.placeholder("<command>")} ${c.placeholder("[options]")}`]
      : []),
    ...(command.run ? [`  ${runUsage(command, path).join(" ")}`] : []),
    ...(command.prompts && Object.keys(command.positionals).length > 0
      ? [`  ${c.hint("Omit positional arguments to run interactively.")}`]
      : []),
    ...(command.passthrough
      ? [`  ${c.hint("Options end at the first argument; it and everything after it are passed on unchanged.")}`]
      : []),
  ];

  return joinSections([
    [c.name(path), c.desc(command.description)],
    section("Usage:", usage),
    ...commandSections(command.subcommands, all),
    section("Arguments:", formatPositionalDefs(command.positionals)),
    section("Options:", formatArgDefs(options)),
    section(
      "Examples:",
      command.examples.map((example) => `  ${c.cmd(example)}`),
    ),
    section("Exit codes:", exitCodeRows()),
    hiddenFooter(command.subcommands, all, `${bin} ${HELP_ALL}${path.slice(bin.length)}`),
  ]);
}

function runUsage(command: CommandShape, path: string): string[] {
  const positionals = positionalUsage(command.positionals);
  return command.passthrough
    ? [c.cmd(path), c.placeholder("[options]"), c.placeholder("[--]"), ...positionals]
    : [c.cmd(path), ...positionals, c.placeholder("[options]")];
}

function section(header: string, lines: readonly string[]): string[] {
  return lines.length > 0 ? [c.header(header), ...lines] : [];
}

function joinSections(sections: readonly string[][]): string {
  return sections
    .filter((lines) => lines.length > 0)
    .map((lines) => lines.join("\n"))
    .join("\n\n");
}

function commandSections(commands: readonly CommandShape[], all: boolean): string[][] {
  const shown = commands.filter((command) => all || command.tier !== "internal");
  const rows = formatColumns(shown.map((command) => [`  ${c.cmd(command.name)}`, c.desc(command.description)]));
  return COMMAND_TIERS.map((tier) =>
    section(
      TIER_HEADERS[tier],
      rows.filter((_, index) => shown[index]?.tier === tier),
    ),
  );
}

function hiddenFooter(commands: readonly CommandShape[], all: boolean, helpAll: string): string[] {
  const hidden = all ? 0 : commands.filter((command) => command.tier === "internal").length;
  if (hidden === 0) return [];
  const noun = hidden === 1 ? "command" : "commands";
  return [`${c.hint("Run")} ${c.cmd(helpAll)} ${c.hint(`to also list ${hidden} internal ${noun}.`)}`];
}

function exitCodeRows(): string[] {
  return formatColumns(Object.entries(EXIT_CODE_DESCRIPTIONS).map(([code, meaning]) => [`  ${code}`, meaning]));
}

function positionalName(name: string, def: PositionalDefinition): string {
  return def.variadic ? `${name}...` : name;
}

function positionalUsage(positionals: Record<string, PositionalDefinition>): string[] {
  return Object.entries(positionals).map(([name, def]) =>
    def.required ? c.arg(`<${positionalName(name, def)}>`) : c.arg(`[${positionalName(name, def)}]`),
  );
}

function formatPositionalDefs(positionals: Record<string, PositionalDefinition>): string[] {
  return formatColumns(
    Object.entries(positionals).map(([name, def]) => [
      `  ${c.arg(positionalName(name, def))}`,
      `${c.desc(def.description ?? "")}${def.required ? "" : c.hint(" (optional)")}`,
    ]),
  );
}

function formatArgDefs(argDefs: Record<string, ArgDefinition>): string[] {
  return formatColumns(
    Object.entries(argDefs).map(([key, def]) => {
      const alias = def.alias ? `${c.flag(`-${def.alias}`)}, ` : ALIAS_COLUMN;
      const value =
        def.type === "boolean" ? "" : ` ${c.placeholder(`<${def.type === "number" ? "number" : "value"}>`)}`;
      const formattedDefault = formatDefault(def);
      const defaultValue = formattedDefault === undefined ? "" : ` (default: ${c.default(formattedDefault)})`;
      return [
        `  ${alias}${c.flag(`--${toKebabCase(key)}`)}${value}`,
        `${c.desc(def.description ?? "")}${defaultValue}`,
      ];
    }),
  );
}

function formatDefault(def: ArgDefinition): string | undefined {
  if (typeof def.displayDefault === "string") return def.displayDefault;
  if (def.default === undefined) return undefined;
  if (def.type === "boolean" && def.default === false) return undefined;
  if (def.type === "string") return `"${def.default}"`;
  return String(def.default);
}

function formatColumns(rows: readonly Row[]): string[] {
  const width = Math.max(0, ...rows.map(([left]) => stripVTControlCharacters(left).length));
  return rows.map(
    ([left, right]) => `${left}${" ".repeat(width - stripVTControlCharacters(left).length + COLUMN_GAP)}${right}`,
  );
}
