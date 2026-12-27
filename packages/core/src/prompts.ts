import type { Writable } from "node:stream";
import * as clack from "@clack/prompts";

import { Cancel } from "./cancel";
import { hasEnded, type InputOptions, untilEndOfInput } from "./end-of-input";
import { UsageError } from "./exit";
import * as framed from "./framed-prompts";
import { canPrompt, isJsonMode } from "./runtime";
import { createSpinner, type Spinner, type SpinnerOptions } from "./spinner";
import { color } from "./util/color";

const PROMPT_HINT = "Pass the value as an argument or option instead";

function unwrap<T>(result: T | typeof clack.CANCEL_SYMBOL): T {
  if (clack.isCancel(result)) {
    throw new Cancel();
  }
  return result;
}

function assertCanPrompt(message: string): void {
  if (canPrompt()) return;
  throw new UsageError(`Cannot prompt for ${message} without a terminal`, PROMPT_HINT);
}

type PromptParams = InputOptions & { message: string };

async function ask<T, TParams extends PromptParams>(
  prompt: (params: TParams) => Promise<T | typeof clack.CANCEL_SYMBOL>,
  params: TParams,
  { edits = false }: { edits?: boolean } = {},
): Promise<T> {
  assertCanPrompt(params.message);
  if (hasEnded(params.input)) throw new Cancel();
  return unwrap(await untilEndOfInput({ ...params, edits }, (signal) => prompt({ ...params, signal })));
}

type Key = readonly [key: string, action: string];

const MOVE: Key = ["↑↓", "navigate"];
const ESCAPE: Key = ["Esc", "cancel"];

function keyRow(...keys: readonly Key[]): string {
  return [...keys, ESCAPE].map(([key, action]) => `${color.bold(key)} ${color.dim(action)}`).join(color.dim(" · "));
}

const CONFIRM_KEYS = keyRow(["Enter", "confirm"]);
const TEXT_KEYS = keyRow(["Enter", "submit"]);
const SELECT_KEYS = keyRow(MOVE, ["Enter", "select"]);
const MULTISELECT_KEYS = keyRow(MOVE, ["Space", "toggle"], ["a", "all"], ["Enter", "confirm"]);

function replaceInstructions(instructions: string[], keys: string): void {
  instructions.splice(0, instructions.length, keys);
}

replaceInstructions(clack.SELECT_INSTRUCTIONS, SELECT_KEYS);
replaceInstructions(clack.MULTISELECT_INSTRUCTIONS, MULTISELECT_KEYS);

export async function confirm(params: Omit<framed.FramedConfirmOptions, "keys">): Promise<boolean> {
  return ask(framed.confirm, { ...params, keys: CONFIRM_KEYS });
}

export async function text(params: Omit<framed.FramedTextOptions, "keys">): Promise<string> {
  return ask(framed.text, { ...params, keys: TEXT_KEYS }, { edits: true });
}

export async function select<T>(params: Parameters<typeof clack.select<T>>[0]): Promise<T> {
  return ask(clack.select<T>, params);
}

export async function multiselect<T>(params: Parameters<typeof clack.multiselect<T>>[0]): Promise<T[]> {
  return ask(clack.multiselect<T>, params);
}

type OutputOptions = { output?: Writable };
type LogOptions = NonNullable<Parameters<typeof clack.log.message>[1]>;
type LogMethod = (message: string, options?: LogOptions) => void;
type MessageOptions = NonNullable<Parameters<typeof clack.intro>[1]>;
type NoteOptions = NonNullable<Parameters<typeof clack.note>[2]>;

function routed<T extends OutputOptions>(options: T): T {
  return isJsonMode() && options.output === undefined ? { ...options, output: process.stderr } : options;
}

function routeLog(method: LogMethod): LogMethod {
  return (message, options = {}) => method(message, routed(options));
}

export const log = {
  error: routeLog(clack.log.error),
  info: routeLog(clack.log.info),
  message: (message?: string | string[], options: LogOptions = {}): void => clack.log.message(message, routed(options)),
  step: routeLog(clack.log.step),
  success: routeLog(clack.log.success),
  warn: routeLog(clack.log.warn),
  warning: routeLog(clack.log.warning),
};

export function intro(title?: string, options: MessageOptions = {}): void {
  clack.intro(title, routed(options));
}

export function outro(message?: string, options: MessageOptions = {}): void {
  clack.outro(message, routed(options));
}

export function cancel(message?: string, options: MessageOptions = {}): void {
  clack.cancel(message, routed(options));
}

export function note(message?: string, title?: string, options: NoteOptions = {}): void {
  clack.note(message, title, routed(options));
}

export function spinner(options: SpinnerOptions = {}): Spinner {
  return createSpinner(routed(options));
}

export { group } from "@clack/prompts";
