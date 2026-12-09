import mri from "mri";
import type { ArgDefinition, ArgType, ArgValue } from "../command/args";
import type { PositionalDefinition } from "../command/positionals";
import { UsageError } from "../exit";
import { closeMatches, didYouMean } from "./did-you-mean";

type ParserOptions = {
  alias: Record<string, string>;
  boolean: string[];
  string: string[];
  default: Record<string, ArgValue>;
};

export type ParsedArgs = Record<string, ArgValue>;

export type GlobalParseResult = { command: string | undefined; flags: ParsedArgs; restArgs: string[] };

export type CommandLocation = { command: string | undefined; before: string[]; restArgs: string[] };

export type CommandParseResult = { args: ParsedArgs; rawPositionals: string[] };

const SHORT_FLAG_LENGTH = 1;
const LONG_FLAG_PREFIX_LENGTH = 2;
const END_OF_OPTIONS = "--";
const STDIN_OPERAND = "-";
const NEGATION_PREFIX = "no-";
const BOOLEAN_VALUES: ReadonlySet<string> = new Set(["false", "true"]);
const LONG_FLAG = /^--([^=]+)(?:=(.*))?$/s;
const LONG_OPTION_NAME = /^--([^-].*)$/s;
const SHORT_FLAGS = /^-([^-=][^=]*)(?:=(.*))?$/s;
const MALFORMED_FLAG = /^(?:---|-no-|-_|-[^-=][^=]*_)/;
const POSITIONALS_KEY = "_";
const MASK = "\0";

export function toKebabCase(str: string): string {
  return str.replace(/([a-z])([A-Z])/g, "$1-$2").toLowerCase();
}

function buildParserOptions(argDefs: Record<string, ArgDefinition>): ParserOptions {
  const opts: ParserOptions = { alias: {}, boolean: [], default: {}, string: [] };

  for (const [key, def] of Object.entries(argDefs)) {
    if (def.type === "boolean") opts.boolean.push(key);
    else opts.string.push(key);

    if (def.alias) opts.alias[def.alias] = key;

    const kebab = toKebabCase(key);
    if (kebab !== key) {
      opts.alias[kebab] = key;
    }

    if (def.default !== undefined) opts.default[key] = def.default;
  }

  return opts;
}

function parseWithMri(argv: string[], options: ParserOptions): ReturnType<typeof mri> {
  const alias: Record<string, string[]> = {};
  for (const [spelling, key] of Object.entries(options.alias)) alias[key] = [...(alias[key] ?? []), spelling];
  const { _: operands, ...flags } = mri(mapOptionTokens(argv, maskToken), {
    alias,
    boolean: [...options.boolean],
    default: { ...options.default },
    string: [...options.string],
  });
  const unmasked = Object.entries(flags).map(([key, value]) => [unmask(key), unmask(value)]);
  return { ...Object.fromEntries(unmasked), _: operands.map(unmask) };
}

function maskToken(token: string): string {
  if (token === STDIN_OPERAND) return `${MASK}${token}`;
  const long = LONG_FLAG.exec(token);
  if (MALFORMED_FLAG.test(token) || isReservedName(long?.[1])) return `--${MASK}${token}`;
  const inline = long ? long[2] : SHORT_FLAGS.exec(token)?.[2];
  return inline === "" ? `${token}${MASK}` : token;
}

function isReservedName(flag: string | undefined): boolean {
  if (flag === undefined) return false;
  const name = flag.startsWith(NEGATION_PREFIX) ? flag.slice(NEGATION_PREFIX.length) : flag;
  return name === POSITIONALS_KEY || name in Object.prototype;
}

function unmask<T>(value: T): T | string {
  return typeof value === "string" && value.startsWith(MASK) ? value.slice(MASK.length) : value;
}

function canonicalName(spelling: string, options: ParserOptions): string {
  return Object.hasOwn(options.alias, spelling) ? (options.alias[spelling] ?? spelling) : spelling;
}

function resolveFlagToken(key: string, argDefs: Record<string, ArgDefinition>): string {
  if (Object.hasOwn(argDefs, key)) return `--${toKebabCase(key)}`;

  const canonical = Object.entries(argDefs).find(([, def]) => def.alias === key)?.[0];
  if (canonical) return `--${toKebabCase(canonical)}`;

  return key.length === SHORT_FLAG_LENGTH ? `-${key}` : `--${key}`;
}

export function validateKnownArgs(
  args: Record<string, unknown>,
  argDefs: Record<string, ArgDefinition>,
  hint: string,
  argv: readonly string[],
  offered: Record<string, ArgDefinition> = argDefs,
): void {
  const { alias } = buildParserOptions(argDefs);
  const unknown = Object.keys(args).find((key) => !Object.hasOwn(argDefs, key) && !Object.hasOwn(alias, key));
  if (unknown === undefined) return;

  const flag = typedFlag(unknown, argv);
  const name = LONG_OPTION_NAME.exec(flag)?.[1];
  const flags = Object.keys(offered).map(toKebabCase);
  const matches = name === undefined ? [] : closeMatches(name, flags).map((match) => `--${match}`);
  throw new UsageError(`Unknown option: ${flag}`, `${didYouMean(matches)}${hint}`);
}

function typedFlag(key: string, argv: readonly string[]): string {
  if (key.startsWith("-")) return key;
  const end = argv.indexOf(END_OF_OPTIONS);
  for (const token of end < 0 ? argv : argv.slice(0, end)) {
    const long = LONG_FLAG.exec(token)?.[1];
    if (long === key || token === `--${NEGATION_PREFIX}${key}`) return `--${long}`;
    if (long === undefined && SHORT_FLAGS.exec(token)?.[1]?.includes(key)) return `-${key}`;
  }
  return resolveFlagToken(key, {});
}

function convertValues(args: Record<string, ArgValue>, argDefs: Record<string, ArgDefinition>): ParsedArgs {
  for (const [key, value] of Object.entries(args)) {
    if (Array.isArray(value)) {
      throw new UsageError(`${resolveFlagToken(key, argDefs)} can only be provided once`);
    }
  }

  const result: ParsedArgs = { ...args };

  for (const [key, def] of Object.entries(argDefs)) {
    const value = args[key];
    if (value === undefined) continue;

    if (def.type === "string" && typeof value === "boolean") throw missingValue(resolveFlagToken(key, argDefs));
    if (def.type !== "number") continue;

    const num = Number(value);
    if (
      typeof value === "boolean" ||
      (typeof value === "string" && value.trim().length === 0) ||
      !Number.isFinite(num)
    ) {
      const flag = resolveFlagToken(key, argDefs);
      throw new UsageError(
        `Invalid number for ${flag}: "${value}"`,
        `Use ${flag}=<number> with a finite numeric value`,
      );
    }
    result[key] = num;
  }

  return result;
}

function missingValue(flag: string): UsageError {
  return new UsageError(`${flag} needs a value`, `Use ${flag}=<value>`);
}

export function locateCommand(argv: readonly string[], globalArgs: Record<string, ArgDefinition>): CommandLocation {
  const opts = buildParserOptions(globalArgs);
  const pinned = pinBooleanFlags([...argv], opts);
  const command = parseWithMri(pinned, opts)._[0];
  const cmdIndex = command === undefined ? -1 : pinned.indexOf(command);
  return {
    before: cmdIndex >= 0 ? argv.slice(0, cmdIndex) : [...argv],
    command,
    restArgs: cmdIndex >= 0 ? argv.slice(cmdIndex + 1) : [],
  };
}

export function operandIndex(argv: readonly string[], argDefs: Record<string, ArgDefinition>): number {
  const opts = buildParserOptions(argDefs);
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index] ?? "";
    if (token === END_OF_OPTIONS) return -1;
    if (token === STDIN_OPERAND || !token.startsWith("-")) return index;
    if (takesNextValue(token, opts, argDefs)) index += 1;
  }
  return -1;
}

function takesNextValue(token: string, options: ParserOptions, definitions: Record<string, ArgDefinition>): boolean {
  if (token.startsWith(`--${NEGATION_PREFIX}`)) return false;
  const long = LONG_FLAG.exec(token);
  const flag = long ?? SHORT_FLAGS.exec(token);
  if (!flag || flag[2] !== undefined) return false;
  const name = long ? (flag[1] ?? "") : (flag[1]?.at(-1) ?? "");
  const type = definitions[canonicalName(name, options)]?.type;
  return type === "string" || type === "number";
}

export function parseGlobalArgs(
  argv: string[],
  globalArgs: Record<string, ArgDefinition>,
  commandGlobalArgs: Record<string, ArgDefinition> = globalArgs,
): GlobalParseResult {
  const opts = buildParserOptions(globalArgs);
  const { before, command, restArgs } = locateCommand(argv, globalArgs);

  const commandOpts = buildParserOptions(commandGlobalArgs);
  validateOccurrences(before, opts, globalArgs, true);
  validateOccurrences(argv, commandOpts, commandGlobalArgs, true);

  const { _: beforePositionals, ...beforeFlags } = parseWithMri(prepareFlagValues(before, opts, globalArgs), opts);
  validateKnownArgs(beforeFlags, globalArgs, "Place command options after the command name", before);
  const { _: restPositionals, ...restFlags } = parseWithMri(pinBooleanFlags(restArgs, commandOpts), commandOpts);

  const flags = convertValues(
    { ...knownFlags(beforeFlags, globalArgs, opts), ...knownFlags(restFlags, commandGlobalArgs, commandOpts) },
    globalArgs,
  );
  return { command, flags, restArgs };
}

function knownFlags(
  flags: Record<string, ArgValue>,
  definitions: Record<string, ArgDefinition>,
  options: ParserOptions,
): Record<string, ArgValue> {
  return Object.fromEntries(
    Object.entries(flags).filter(([key]) => Object.hasOwn(definitions, key) || Object.hasOwn(options.alias, key)),
  );
}

export function declaredArgs(args: ParsedArgs, definitions: Record<string, ArgDefinition>): ParsedArgs {
  return Object.fromEntries(
    Object.keys(definitions).flatMap((key): [string, ArgValue][] => {
      const value = args[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
}

export function parseCommandArgs(argv: string[], argDefs: Record<string, ArgDefinition> = {}): CommandParseResult {
  const opts = buildParserOptions(argDefs);
  const normalised = normaliseNegatedAliases(argv, opts);
  validateOccurrences(normalised, opts, argDefs);
  const parsed = parseWithMri(prepareFlagValues(normalised, opts, argDefs), opts);

  const { _: rawPositionals, ...stringArgs } = parsed;
  const args = convertValues(stringArgs as Record<string, ArgValue>, argDefs);

  return { args, rawPositionals: rawPositionals.map(String) };
}

function validateOccurrences(
  argv: string[],
  options: ParserOptions,
  definitions: Record<string, ArgDefinition>,
  knownOnly = false,
): void {
  const seen = new Set<string>();
  for (const token of argv) {
    if (token === END_OF_OPTIONS) break;
    const prefix = token.match(/^-+/)?.[0];
    if (!prefix || MALFORMED_FLAG.test(token)) continue;
    const body = token.slice(prefix.length);
    const name = body.split("=", SHORT_FLAG_LENGTH)[0] ?? "";
    const names = body.startsWith(NEGATION_PREFIX)
      ? [body.slice(NEGATION_PREFIX.length)]
      : prefix.length === LONG_FLAG_PREFIX_LENGTH
        ? [name]
        : [...name];
    for (const spelling of names) {
      const canonical = canonicalName(spelling, options);
      if (knownOnly && !Object.hasOwn(definitions, canonical)) continue;
      if (seen.has(canonical)) {
        throw new UsageError(`${resolveFlagToken(canonical, definitions)} can only be provided once`);
      }
      seen.add(canonical);
    }
  }
}

function mapOptionTokens(argv: string[], map: (token: string, next: string | undefined) => string): string[] {
  const end = argv.indexOf(END_OF_OPTIONS);
  return argv.map((token, index) => (end >= 0 && index >= end ? token : map(token, argv[index + 1])));
}

function pinBooleanFlags(argv: string[], options: ParserOptions): string[] {
  return mapOptionTokens(argv, (token) => {
    const flag = LONG_FLAG.exec(token) ?? SHORT_FLAGS.exec(token);
    if (!flag || flag[2] !== undefined || token.startsWith(`--${NEGATION_PREFIX}`)) return token;
    const name = token.startsWith("--") ? (flag[1] ?? "") : (flag[1]?.at(-1) ?? "");
    return options.boolean.includes(canonicalName(name, options)) ? `${token}=true` : token;
  });
}

function prepareFlagValues(
  argv: string[],
  options: ParserOptions,
  definitions: Record<string, ArgDefinition>,
): string[] {
  const typeOf = (spelling: string) => definitions[canonicalName(spelling, options)]?.type;
  const takesNext = (next: string | undefined, type: ArgType | undefined) =>
    next !== undefined && (!next.startsWith("-") || (type === "string" && next === STDIN_OPERAND));

  const checked = mapOptionTokens(argv, (token, next) => {
    const long = LONG_FLAG.exec(token);
    const short = long ? null : SHORT_FLAGS.exec(token);
    if (token.startsWith(`--${NEGATION_PREFIX}`) || MALFORMED_FLAG.test(token)) return token;

    const names = long ? [long[1] ?? ""] : [...(short?.[1] ?? "")];
    const inline = long ? long[2] : short?.[2];
    for (const [index, name] of names.entries()) {
      const type = typeOf(name);
      const last = index === names.length - 1;
      const flag = resolveFlagToken(canonicalName(name, options), definitions);
      const absent = !last || (inline === undefined && !takesNext(next, type));
      if (type === "string" && (absent || inline === "")) throw missingValue(flag);
      if (type === "number" && absent) throw new UsageError(`${flag} needs a value`, `Use ${flag}=<number>`);
      if (type === "boolean" && last && inline !== undefined && !BOOLEAN_VALUES.has(inline)) {
        throw new UsageError(`Invalid value for ${flag}: "${inline}"`, `Use ${flag}=true or ${flag}=false`);
      }
    }
    return token;
  });

  return pinBooleanFlags(checked, options);
}

function normaliseNegatedAliases(argv: string[], opts: ParserOptions): string[] {
  return mapOptionTokens(argv, (token) =>
    token.replace(/^--(no-[^=]+)(=.*)?$/, (original, flag: string, value: string | undefined) => {
      const canonical = opts.alias[flag];
      return canonical && opts.boolean.includes(canonical) ? `--${canonical}${value ?? ""}` : original;
    }),
  );
}

export function mapPositionals(
  raw: string[],
  defs: Record<string, PositionalDefinition>,
): Record<string, string | string[] | undefined> {
  const result: Record<string, string | string[] | undefined> = {};
  const entries = Object.entries(defs);

  for (const [i, [name, def]] of entries.entries()) {
    result[name] = def.variadic ? raw.slice(i) : raw[i];
  }

  return result;
}

export function validatePositionals(
  positionals: Record<string, string | string[] | undefined>,
  defs: Record<string, PositionalDefinition>,
): string | null {
  for (const [name, def] of Object.entries(defs)) {
    if (!def.required) continue;

    const value = positionals[name];
    const isEmpty = Array.isArray(value) ? value.length === 0 : !value;

    if (isEmpty) {
      return `Missing required argument: <${name}${def.variadic ? "..." : ""}>`;
    }
  }
  return null;
}

export function surplusPositional(raw: string[], defs: Record<string, PositionalDefinition>): string | undefined {
  const entries = Object.values(defs);
  if (entries.some((def) => def.variadic)) return undefined;
  return raw[entries.length];
}
