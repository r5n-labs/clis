import { isAbsolute } from "node:path";
import { braceWords } from "./shell-braces";
import { expandNames, type Placed, plainNames, readings } from "./shell-places";
import { baseName, SHELL, SHELL_CODE, type ShellCommand } from "./shell-words";
import { commandWords, isOption, isReader, type Runner, runnerOf, runsCode, simpleWords } from "./shell-writes";

export type Token = { value: string; glued: boolean; code: boolean };
export type Flow = { onward: number | null; outputs: Located[] };
type Located = { text: string; placed: Placed };
type ScriptRole = { name: string; scripts: Located[] };
type ReadIndex = { texts: Map<string, number[]>; paths: Map<string, number[]>; bases: Map<string, number[]> };

const FEEDING = new WeakMap<readonly Placed[], ReadIndex>();

const TOKEN_PARTS = /([\s'"`;&|()<>=,]+)|([^\s'"`;&|()<>=,]+)/g;
const WORD_PARTS = /([\s'"`;&|()<>=]+)|([^\s'"`;&|()<>=]+)/g;
const GLUED = /[)`]$/;
const PIPES = new Set(["|", "|&", ">("]);
const TEE = "tee";
const EVAL = "eval";
const XARGS = "xargs";
const SOURCES = new Set(["source", "."]);
const ARG_FILE = new Set(["-a", "--arg-file"]);
const ARG_FILE_VALUE = "--arg-file=";
const RUNNERS = new Set(["bun", "deno"]);
const RUN = "run";
const TEST = "test";

export function tokensOf(text: string, code: boolean): Token[] {
  const tokens: Token[] = [];
  let gap = "";
  for (const [, breaks, value] of text.matchAll(code ? TOKEN_PARTS : WORD_PARTS)) {
    if (value === undefined) {
      gap = breaks ?? "";
      continue;
    }
    const glued = GLUED.test(gap);
    for (const word of code ? [value] : braceWords(value)) {
      const parts = [...word.matchAll(TOKEN_PARTS)].flatMap(([, , part]) => (part === undefined ? [] : [part]));
      tokens.push(...parts.map((part, at) => ({ code, glued: glued && at === 0, value: part })));
    }
  }
  return tokens;
}

export function flowOf(placed: readonly Placed[], index: number): Flow {
  const entry = placed[index];
  const outputs = entry === undefined ? [] : outputsOf(entry);
  let position = index;
  while (position < placed.length) {
    const next = placed[position + 1];
    if (next?.command.separators.some((separator) => PIPES.has(separator))) {
      if (!isTee(next.command) && !isReader(next.command)) return { onward: position + 1, outputs };
      outputs.push(...teeFiles(next.command).map((text) => ({ placed: next, text })));
      position += 1;
      continue;
    }
    const closer = placed[position]?.closer ?? null;
    if (closer === null || closer <= position) break;
    position = closer;
  }
  return { onward: null, outputs };
}

export function isQuiet(placed: readonly Placed[], index: number, flow = flowOf(placed, index)): boolean {
  const entry = placed[index];
  return entry !== undefined && !entry.nested && flow.onward === null && !feedsLater(placed, index, flow.outputs);
}

export function fedRunner(placed: readonly Placed[]): string | null {
  const roles = placed.map(scriptRole);
  const scripts = readIndex(roles.map(({ scripts }) => scripts));
  for (const index of placed.keys()) {
    const reader = firstReader(scripts, flowOf(placed, index).outputs, index);
    if (reader !== null) return roles[reader]?.name ?? null;
  }
  return null;
}

export function runnerScript({ name, rest }: Runner): string | undefined {
  if (name === EVAL || (SHELL.test(name) && rest.some((word) => SHELL_CODE.test(word)))) return undefined;
  const [first, second] = rest.filter((word) => !isOption(word));
  return RUNNERS.has(name) && first === RUN ? second : first;
}

export function feedsLater(placed: readonly Placed[], index: number, outputs: readonly Located[]): boolean {
  if (outputs.length === 0) return false;
  let reads = FEEDING.get(placed);
  if (reads === undefined) {
    reads = readIndex(placed.map((later, at) => feedingReads(placed, later, at)));
    FEEDING.set(placed, reads);
  }
  return firstReader(reads, outputs, index) !== null;
}

function feedingReads(placed: readonly Placed[], later: Placed, at: number): Located[] {
  const reads = [...scriptRole(later).scripts, ...listFiles(later), ...substituted(later)];
  const passesOn = isReader(later.command) && (later.nested || flowOf(placed, at).onward !== null);
  return passesOn ? [...reads, ...readWords(later)] : reads;
}

function readIndex(reads: readonly (readonly Located[])[]): ReadIndex {
  const index: ReadIndex = { bases: new Map(), paths: new Map(), texts: new Map() };
  for (const [at, located] of reads.entries()) {
    for (const read of located) {
      const text = normalText(read);
      listed(index.texts, text, at);
      for (const path of readings(text, read.placed.place)) listed(index.paths, path, at);
      if (!isAbsolute(text) && read.placed.place.unknown) listed(index.bases, baseName(text), at);
    }
  }
  return index;
}

function listed(map: Map<string, number[]>, key: string, at: number): void {
  const list = map.get(key);
  if (list === undefined) map.set(key, [at]);
  else if (list.at(-1) !== at) list.push(at);
}

function firstReader(index: ReadIndex, outputs: readonly Located[], after: number): number | null {
  let first: number | null = null;
  for (const output of outputs) {
    const text = normalText(output);
    const keys = [
      index.texts.get(text),
      index.bases.get(baseName(text)),
      ...readings(text, output.placed.place).map((path) => index.paths.get(path)),
    ];
    for (const list of keys) {
      const found = list === undefined ? null : firstAfter(list, after);
      if (found !== null && (first === null || found < first)) first = found;
    }
  }
  return first;
}

function firstAfter(list: readonly number[], after: number): number | null {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if ((list[middle] ?? after) <= after) low = middle + 1;
    else high = middle;
  }
  return list[low] ?? null;
}

function normalText({ placed, text }: Located): string {
  return plainNames(expandNames(text, placed));
}

function outputsOf(entry: Placed): Located[] {
  return [...entry.command.outputs, ...teeFiles(entry.command)].map((text) => ({ placed: entry, text }));
}

function isTee(command: ShellCommand): boolean {
  return simpleWords(command)[0] === TEE;
}

function teeFiles(command: ShellCommand): string[] {
  const [name, ...args] = simpleWords(command);
  return name === TEE ? args.filter((arg) => !isOption(arg)) : [];
}

function scriptRole(placed: Placed): ScriptRole {
  const words = commandWords(placed.command);
  const [program] = words;
  const name = baseName(program ?? "");
  const runner = runnerOf(placed.command) ?? launchedRunner(placed.command);
  const script = runner === null ? undefined : runnerScript(runner);
  const sourced = SOURCES.has(name) ? words[1] : undefined;
  const scripts = [program, script, sourced, ...(runner === null ? [] : runnerReads(placed.command, runner))];
  const named = scripts.filter((text): text is string => text !== undefined);
  return { name: runner?.name ?? name, scripts: named.map((text) => ({ placed, text })) };
}

function launchedRunner(command: ShellCommand): Runner | null {
  if (isReader(command)) return null;
  const words = commandWords(command);
  const at = words.findIndex((word) => runsCode(baseName(word)));
  const name = words[at];
  return name === undefined ? null : { name: baseName(name), rest: words.slice(at + 1) };
}

function runnerReads(command: ShellCommand, { name, rest }: Runner): string[] {
  if (RUNNERS.has(name) && rest.find((word) => !isOption(word)) === TEST) return [];
  return [...rest, ...command.documents].flatMap((text) => tokensOf(text, true).map(({ value }) => value));
}

function listFiles(placed: Placed): Located[] {
  const [name, ...args] = simpleWords(placed.command);
  const files = name === XARGS ? argumentFiles(args) : [];
  return [...files, ...placed.command.inputs].map((text) => ({ placed, text }));
}

function substituted(placed: Placed): Located[] {
  return placed.command.expanded.flatMap((text) => tokensOf(text, true).map(({ value }) => ({ placed, text: value })));
}

function readWords(placed: Placed): Located[] {
  return [...placed.command.words, ...placed.command.inputs].map((text) => ({ placed, text }));
}

function argumentFiles(args: readonly string[]): string[] {
  return args.flatMap((arg, index) => {
    if (arg.startsWith(ARG_FILE_VALUE)) return [arg.slice(ARG_FILE_VALUE.length)];
    return ARG_FILE.has(arg) ? args.slice(index + 1, index + 2) : [];
  });
}
