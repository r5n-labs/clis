import { tmpdir } from "node:os";
import { basename, isAbsolute, join, resolve } from "node:path";
import { ARI_DIRECTORY } from "../store";
import { isDirectory } from "./projects";
import { type ShellCommand, shellCommands } from "./shell-words";
import { CD, isDirectoryCommand, isOption, POPD, PUSHD, pathspecBase, simpleWords } from "./shell-writes";

export type Place = { directories: readonly string[]; unknown: boolean };
export type Placed = {
  command: ShellCommand;
  place: Place;
  nested: boolean;
  names: ReadonlyMap<string, string>;
  exported: ReadonlySet<string>;
  closer: number | null;
};
export type PlaceStart = {
  place: Place;
  names: ReadonlyMap<string, string>;
  exported: ReadonlySet<string>;
  nested: boolean;
  roots: readonly string[];
};
export type AriName = { prefix: string; suffix: string; loose: boolean };

type Move = { kept: readonly Place[]; target: Place };
type Frame = {
  place: Place;
  previous: Place | null;
  stack: Place[];
  names: Map<string, string>;
  exported: Set<string>;
  pending: Set<string>;
  move: Move | null;
};
type FrameChange = "push" | "pop" | null;
type Shape = { changes: FrameChange[]; depth: number; compound: boolean; closer: number | null };
type Group = { at: number; closer: string; depth: number };
type MoveInput = {
  commands: readonly ShellCommand[];
  index: number;
  placed: Placed;
  roots: readonly string[];
  shapes: readonly Shape[];
};

const UNKNOWN: Place = { directories: [], unknown: true };
const OPENERS = new Set(["(", "<(", ">("]);
const CLOSER = ")";
const BACKTICK = "`";
const AND = "&&";
const KEEPS_MOVE = new Set([AND, "(", "<(", ">(", ")", BACKTICK]);
const CONDITIONAL = new Set([AND, "||", "|", "|&"]);
const SKIPPABLE = new Set(["||", "|", "|&"]);
const DETACHED = new Set(["|", "|&", "&"]);
const GROUP_CLOSERS: ReadonlyMap<string, string> = new Map([
  ["{", "}"],
  ["case", "esac"],
  ["for", "done"],
  ["if", "fi"],
  ["select", "done"],
  ["until", "done"],
  ["while", "done"],
]);
const CASE_END = "esac";
const CD_OPTIONS = new Set(["-L", "-P", "-e", "-@", "--"]);
const STACK_ENTRY = /^[+-]\d+$/;
const PREVIOUS = "-";
const NAME_REFERENCE = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g;
const BRACED_NAME = /\$\{([A-Za-z_]\w*)\}/g;
const ASSIGNED = /^([A-Za-z_]\w*)(\+?)=([\s\S]*)$/;
const EXPORT = "export";
const KEEPS_NAMES = new Set([EXPORT, "readonly"]);
const EVAL = "eval";
const WORD_SEPARATOR = " ";
const MKTEMP = "mktemp";
const MKTEMP_WORD = /^\$\(\s*mktemp((?:\s[^()`]*)?)\)$/;
const OPEN_SUBSTITUTION = "$";
const OPEN_PARENTHESIS = "(";
const WORKING_DIRECTORY = "PWD";
const ARI_IN_SEGMENT = /(?<![\w-])\.ari(?![\w.-])/i;
const LOOSE = /[*?[]/;
const BRACES = /[{}]/g;
const DOT = ".";
const CLASS_OPEN = "[";
const CLASS_CLOSE = "]";
const CLASS_NOT = "!";
const CLASS_ESCAPES = /[\\\]]/g;
const LITERAL_ESCAPES = /[.+^$()|\\{}[\]]/g;
const GLOB_SOURCE: ReadonlyMap<string, string> = new Map([
  ["*", "[^/]*"],
  ["?", "[^/]"],
]);
const SEGMENT_SEPARATOR = "/";
const MKTEMP_FLAGS = /^-[dqut]+$/;
const MKTEMP_SYSTEM_FLAG = "t";
const MKTEMP_SWITCHES = new Set(["--directory", "--quiet", "--dry-run"]);
const MKTEMP_SUFFIX = "--suffix=";
const MKTEMP_TMPDIR = "--tmpdir";
const MKTEMP_TMPDIR_VALUE = "--tmpdir=";
const MKTEMP_PARENT = "-p";
const MKTEMP_TEMPLATE = "tmp.XXXXXXXXXX";
const BLANKS = /\s+/;
const NO_SHAPE: Shape = { changes: [], closer: null, compound: false, depth: 0 };

export const DYNAMIC_WORD = /[$`*?[{]|^~/;

export function startAt(cwd: string, roots: readonly string[]): PlaceStart {
  return { exported: new Set(), names: new Map(), nested: false, place: { directories: [cwd], unknown: false }, roots };
}

export function placeCommands(commands: readonly ShellCommand[], start: PlaceStart): Placed[] {
  const shapes = commandShapes(commands);
  const saved: Frame[] = [];
  let frame: Frame = {
    exported: new Set(start.exported),
    move: null,
    names: new Map(start.names),
    pending: new Set(),
    place: start.place,
    previous: null,
    stack: [],
  };
  return commands.map((command, index) => {
    const shape = shapes[index] ?? NO_SHAPE;
    for (const [at, separator] of command.separators.entries()) {
      if (!KEEPS_MOVE.has(separator)) settle(frame);
      const change = shape.changes[at] ?? null;
      if (change === "push") saved.push(frame);
      if (change === "push") frame = copied(frame);
      if (change === "pop") frame = saved.pop() ?? frame;
    }
    const placed: Placed = {
      closer: shape.closer,
      command,
      exported: new Set(frame.exported),
      names: new Map(frame.names),
      nested: start.nested || saved.length > 0,
      place: frame.place,
    };
    const input = { commands, index, placed, roots: start.roots, shapes };
    recordNames(frame, input);
    move(frame, input);
    return placed;
  });
}

export function childNames(
  from: Placed,
  assigned: readonly string[],
  inherits: boolean,
): Pick<PlaceStart, "exported" | "names"> {
  const names = new Map(inherits ? [...from.names].filter(([name]) => from.exported.has(name)) : []);
  const exported = new Set(inherits ? from.exported : []);
  for (const word of assigned) {
    const [, name = "", appended, value = ""] = ASSIGNED.exec(word) ?? [];
    const expanded = expandNames(value, from);
    exported.add(name);
    if (appended === "" && !DYNAMIC_WORD.test(expanded)) names.set(name, expanded);
    else names.delete(name);
  }
  return { exported, names };
}

export function workTreePlace(place: Place, workTree: string): Place {
  if (DYNAMIC_WORD.test(workTree)) return union([place, UNKNOWN]);
  const top = place.unknown && isAbsolute(workTree) ? [resolve(workTree)] : [];
  const directories = place.directories.map((directory) => pathspecBase(directory, workTree));
  return { directories: [...new Set([...directories, ...top])], unknown: place.unknown };
}

export function expandNames(text: string, placed: Placed): string {
  return text.replace(NAME_REFERENCE, (reference, braced: string | undefined, bare: string | undefined) => {
    const name = braced ?? bare ?? "";
    const value = placed.names.get(name);
    if (value !== undefined) return value;
    const directory = singleDirectory(placed.place);
    return name === WORKING_DIRECTORY && directory !== null ? directory : reference;
  });
}

export function plainNames(text: string): string {
  return text.replace(BRACED_NAME, (_, name: string) => `${OPEN_SUBSTITUTION}${name}`);
}

export function ariName(path: string, globs: boolean): AriName | null {
  const segments = path.split(SEGMENT_SEPARATOR);
  const at = segments.findIndex((_, index) => namesAri(segments, index, globs));
  const segment = segments[at];
  if (segment === undefined) return null;
  const named = segment.search(ARI_IN_SEGMENT);
  return {
    loose: named !== -1 && LOOSE.test(segment.slice(0, named)),
    prefix: segments
      .slice(0, at)
      .map((part) => `${part}${SEGMENT_SEPARATOR}`)
      .join(""),
    suffix: [ARI_DIRECTORY, ...segments.slice(at + 1)].join(SEGMENT_SEPARATOR),
  };
}

export function readings(path: string, { directories }: Place): string[] {
  return isAbsolute(path) ? [resolve(path)] : directories.map((directory) => resolve(directory, path));
}

export function placeWithin(place: Place, path: string): Place {
  return DYNAMIC_WORD.test(path) ? UNKNOWN : within(place, path);
}

function namesAri(segments: readonly string[], index: number, globs: boolean): boolean {
  const segment = segments[index] ?? "";
  if (ARI_IN_SEGMENT.test(segment)) return true;
  if (!globs || (index === 1 && segments[0] === "")) return false;
  return segments.slice(index + 1).every((part) => part === "") && globMatchesAri(segment.replace(BRACES, ""));
}

function globMatchesAri(pattern: string): boolean {
  if (!pattern.startsWith(DOT) || !LOOSE.test(pattern)) return false;
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index] ?? "";
    const end = char === CLASS_OPEN ? pattern.indexOf(CLASS_CLOSE, index + 2) : -1;
    if (end !== -1) {
      const body = pattern.slice(index + 1, end).replace(CLASS_ESCAPES, "\\$&");
      source += `[${body.startsWith(CLASS_NOT) ? `^${body.slice(1)}` : body}]`;
      index = end;
    } else source += GLOB_SOURCE.get(char) ?? char.replace(LITERAL_ESCAPES, "\\$&");
  }
  try {
    return new RegExp(`^${source}$`, "i").test(ARI_DIRECTORY);
  } catch {
    return false;
  }
}

function commandShapes(commands: readonly ShellCommand[]): Shape[] {
  const kinds: string[] = [];
  const groups: Group[] = [];
  const closers = new Map<number, number>();
  const shapes = commands.map((command, index) => {
    const changes = command.separators.map((separator) =>
      closesCasePattern(groups, kinds, separator) ? null : frameChange(kinds, separator),
    );
    const first = command.words[0] ?? "";
    const open = groups.at(-1);
    if (open !== undefined && first === open.closer) {
      groups.pop();
      closers.set(open.at, index);
    }
    const closer = GROUP_CLOSERS.get(first);
    if (closer !== undefined) groups.push({ at: index, closer, depth: kinds.length });
    return { changes, depth: kinds.length, group: groups.at(-1)?.at ?? null };
  });
  return shapes.map(({ group, ...shape }) => ({
    ...shape,
    closer: group === null ? null : (closers.get(group) ?? null),
    compound: group !== null,
  }));
}

function closesCasePattern(groups: readonly Group[], kinds: readonly string[], separator: string): boolean {
  const open = groups.at(-1);
  return separator === CLOSER && open?.closer === CASE_END && open.depth === kinds.length;
}

function frameChange(kinds: string[], separator: string): FrameChange {
  if (OPENERS.has(separator) || (separator === BACKTICK && kinds.at(-1) !== BACKTICK)) {
    kinds.push(separator);
    return "push";
  }
  if (separator !== CLOSER && separator !== BACKTICK) return null;
  return kinds.pop() === undefined ? null : "pop";
}

function copied(frame: Frame): Frame {
  return {
    ...frame,
    exported: new Set(frame.exported),
    names: new Map(frame.names),
    pending: new Set(frame.pending),
    stack: [...frame.stack],
  };
}

function settle(frame: Frame): void {
  for (const name of frame.pending) frame.names.delete(name);
  frame.pending.clear();
  if (frame.move === null) return;
  frame.place = union([frame.move.target, ...frame.move.kept]);
  frame.move = null;
}

function recordNames(frame: Frame, input: MoveInput): void {
  const { command } = input.placed;
  const { words } = command;
  const [program = "", ...args] = simpleWords(command);
  if (program === EVAL) {
    for (const inner of shellCommands(args.join(WORD_SEPARATOR))) forgetRebound(frame, inner.words);
    return;
  }
  const exporting = words[0] === EXPORT;
  const assignments = exporting ? words.slice(1) : words;
  if (assignments.length === 0 || !assignments.every((word) => ASSIGNED.test(word))) {
    forgetRebound(frame, words);
    return;
  }
  const certain = standsAlone(input);
  const joined = !certain && joinedByAnd(input);
  for (const [position, word] of assignments.entries()) {
    const [, name = "", appended, value = ""] = ASSIGNED.exec(word) ?? [];
    const last = position === assignments.length - 1;
    const recorded = appended === "" && (certain || joined) ? assignedValue(value, last, input) : null;
    if (exporting) frame.exported.add(name);
    if (joined) frame.pending.add(name);
    if (recorded === null) frame.names.delete(name);
    else frame.names.set(name, recorded);
  }
}

function forgetRebound(frame: Frame, words: readonly string[]): void {
  const [first = ""] = words;
  const keeps = KEEPS_NAMES.has(first) && !words.slice(1).some(isOption);
  for (const word of words) {
    const assigned = ASSIGNED.exec(word)?.[1];
    if (assigned !== undefined) frame.names.delete(assigned);
    else if (!keeps) frame.names.delete(word);
    else if (first === EXPORT && word !== first) frame.exported.add(word);
  }
}

function assignedValue(
  value: string,
  last: boolean,
  { commands, index, placed }: Pick<MoveInput, "commands" | "index" | "placed">,
): string | null {
  const words = (last ? flattenedMktemp(value, commands, index) : null) ?? substitutedMktemp(value);
  if (words !== null) return singleDirectory(mktempPlace(words, placed));
  const expanded = expandNames(value, placed);
  return DYNAMIC_WORD.test(expanded) ? null : expanded;
}

function substitutedMktemp(word: string): string[] | null {
  const substituted = MKTEMP_WORD.exec(word)?.[1];
  return substituted === undefined ? null : substituted.trim().split(BLANKS).filter(Boolean);
}

function flattenedMktemp(value: string, commands: readonly ShellCommand[], index: number): string[] | null {
  const opener = value === OPEN_SUBSTITUTION ? OPEN_PARENTHESIS : value === "" ? BACKTICK : null;
  const closer = opener === OPEN_PARENTHESIS ? CLOSER : BACKTICK;
  const inner = commands[index + 1];
  const after = commands[index + 2];
  if (opener === null || inner === undefined) return null;
  if (inner.separators.length !== 1 || inner.separators[0] !== opener) return null;
  const [program, ...words] = simpleWords(inner);
  if (program !== MKTEMP || (after !== undefined && after.separators[0] !== closer)) return null;
  return words;
}

function singleDirectory({ directories, unknown }: Place): string | null {
  return !unknown && directories.length === 1 ? (directories[0] ?? null) : null;
}

function move(frame: Frame, input: MoveInput): void {
  const { command } = input.placed;
  const directory = isDirectoryCommand(command);
  if (!directory && !evaluatesMove(command)) return;
  const [name = "", ...args] = simpleWords(command);
  const old = frame.place;
  const target = !directory ? UNKNOWN : name === POPD ? popped(frame, args) : movedTo(frame, name, args, input);
  if (name === PUSHD) frame.stack.push(old);
  const certain = directory && unconditional(name, input) && exists(target);
  const kept = [...(frame.move?.kept ?? []), ...(certain ? [] : [old])];
  const skippable = command.separators.some((separator) => SKIPPABLE.has(separator));
  frame.previous = old;
  frame.place = skippable ? union([target, ...kept]) : target;
  frame.move = skippable ? null : { kept, target };
}

function popped(frame: Frame, args: readonly string[]): Place {
  return args.length > 0 ? UNKNOWN : (frame.stack.pop() ?? UNKNOWN);
}

function movedTo(frame: Frame, name: string, args: readonly string[], input: MoveInput): Place {
  const start = name === CD ? args.findIndex((arg) => !CD_OPTIONS.has(arg)) : 0;
  const operands = start === -1 ? [] : args.slice(start);
  const [operand] = operands;
  if (operand === undefined || operands.length > 1) return UNKNOWN;
  if (operand === PREVIOUS && name === CD) return frame.previous ?? UNKNOWN;
  if (name === PUSHD && STACK_ENTRY.test(operand)) return UNKNOWN;
  const temporary = flattenedMktemp(operand, input.commands, input.index) ?? substitutedMktemp(operand);
  if (temporary !== null) return mktempPlace(temporary, input.placed);
  const expanded = expandNames(operand, input.placed);
  if (!DYNAMIC_WORD.test(expanded)) return within(frame.place, expanded);
  const ari = ariName(expanded, true);
  const directories = ari === null ? [] : input.roots.map((root) => join(root, ari.suffix));
  return { directories, unknown: true };
}

function within({ directories, unknown }: Place, path: string): Place {
  if (isAbsolute(path)) return { directories: [resolve(path)], unknown: false };
  return { directories: [...new Set(directories.map((directory) => resolve(directory, path)))], unknown };
}

function evaluatesMove(command: ShellCommand): boolean {
  const [name = "", ...args] = simpleWords(command);
  if (name !== EVAL) return false;
  return shellCommands(args.join(WORD_SEPARATOR)).some((inner) => isDirectoryCommand(inner) || evaluatesMove(inner));
}

function unconditional(name: string, input: MoveInput): boolean {
  return input.placed.command.words[0] === name && standsAlone(input);
}

function standsAlone(input: MoveInput): boolean {
  const { separators } = input.placed.command;
  return !compound(input) && !separators.some((separator) => CONDITIONAL.has(separator)) && !detached(input);
}

function joinedByAnd(input: MoveInput): boolean {
  const { separators } = input.placed.command;
  if (compound(input) || detached(input) || !separators.includes(AND)) return false;
  return !separators.some((separator) => SKIPPABLE.has(separator));
}

function compound({ index, shapes }: MoveInput): boolean {
  return (shapes[index] ?? NO_SHAPE).compound;
}

function detached({ commands, index, shapes }: MoveInput): boolean {
  const { depth } = shapes[index] ?? NO_SHAPE;
  const next = commands.findIndex((_, later) => later > index && (shapes[later]?.depth ?? 0) <= depth);
  return next !== -1 && (commands[next]?.separators ?? []).some((separator) => DETACHED.has(separator));
}

function exists(place: Place): boolean {
  const directory = singleDirectory(place);
  return directory !== null && isDirectory(directory);
}

function mktempPlace(words: readonly string[], placed: Placed): Place {
  let parent: string | null = null;
  let system = false;
  let template: string | null = null;
  for (let index = 0; index < words.length; index += 1) {
    const word = expandNames(words[index] ?? "", placed);
    if (DYNAMIC_WORD.test(word)) return UNKNOWN;
    if (MKTEMP_FLAGS.test(word)) system ||= word.includes(MKTEMP_SYSTEM_FLAG);
    else if (word === MKTEMP_TMPDIR) system = true;
    else if (word.startsWith(MKTEMP_TMPDIR_VALUE)) parent = word.slice(MKTEMP_TMPDIR_VALUE.length);
    else if (word === MKTEMP_PARENT) {
      parent = expandNames(words[index + 1] ?? "", placed);
      index += 1;
      if (DYNAMIC_WORD.test(parent)) return UNKNOWN;
    } else if (MKTEMP_SWITCHES.has(word) || word.startsWith(MKTEMP_SUFFIX)) continue;
    else if (isOption(word) || template !== null) return UNKNOWN;
    else template = word;
  }
  if (parent !== null) return within(within(placed.place, parent), template ?? MKTEMP_TEMPLATE);
  if (system) return within(placed.place, join(tmpdir(), basename(template ?? MKTEMP_TEMPLATE)));
  return within(placed.place, template ?? join(tmpdir(), MKTEMP_TEMPLATE));
}

function union(places: readonly Place[]): Place {
  return {
    directories: [...new Set(places.flatMap(({ directories }) => directories))],
    unknown: places.some(({ unknown }) => unknown),
  };
}
