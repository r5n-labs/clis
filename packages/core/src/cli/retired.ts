import { type CommandShape, isCommandName } from "../command";
import { UsageError } from "../exit";
import { findCommand } from "./command-path";
import { HELP_COMMAND } from "./global-args";
import type { RetiredCommand } from "./types";

const RETIRED_TAG = "RetiredCommand";
const PATH_SEPARATOR = " ";

export function retiredWords(entry: RetiredCommand): string[] {
  return entry.path.split(PATH_SEPARATOR);
}

export function matchRetired(retired: readonly RetiredCommand[], words: readonly string[]): RetiredCommand | undefined {
  return retired
    .filter((entry) => retiredWords(entry).every((word, index) => words[index] === word))
    .toSorted((a, b) => retiredWords(b).length - retiredWords(a).length)[0];
}

export function rejectRetired(bin: string, retired: readonly RetiredCommand[], words: readonly string[]): void {
  const entry = matchRetired(retired, words);
  if (!entry) return;
  throw new UsageError(`"${bin} ${entry.path}" was removed`, entry.hint ?? `Run "${entry.replacement}" instead.`, {
    tag: RETIRED_TAG,
  });
}

export function validateRetired(
  owner: string,
  commands: readonly CommandShape[],
  retired: readonly RetiredCommand[],
): void {
  const seen = new Set<string>();
  for (const entry of retired) {
    const label = `${owner} retires "${entry.path}"`;
    const words = retiredWords(entry);
    if (!words.every(isCommandName)) throw new Error(`${label}: each word must be a lower-case command name`);
    if (words[0] === HELP_COMMAND) throw new Error(`${label}: "${HELP_COMMAND}" belongs to the framework`);
    if (seen.has(entry.path)) throw new Error(`${label} more than once`);
    if (entry.replacement.trim() === "") throw new Error(`${label} without a replacement`);
    if (entry.hint?.trim() === "") throw new Error(`${label} with an empty hint`);
    const conflict = liveConflict(commands, words);
    if (conflict) throw new Error(`${label}, which ${conflict}`);
    seen.add(entry.path);
  }
}

function liveConflict(commands: readonly CommandShape[], words: readonly string[]): string | undefined {
  let level = commands;
  for (const [index, word] of words.entries()) {
    const command = findCommand(level, word);
    if (!command) return undefined;
    if (index === words.length - 1) return "is a live command";
    if (command.passthrough) return `extends the passthrough command "${command.name}"`;
    level = command.subcommands;
  }
  return undefined;
}
