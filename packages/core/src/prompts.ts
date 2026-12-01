import type { Writable } from "node:stream";
import * as clack from "@clack/prompts";

import { Cancel } from "./cancel";
import { UsageError } from "./exit";
import { canPrompt, isJsonMode } from "./runtime";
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

type HintPart = { key?: string; text: string };

function formatHint(parts: readonly HintPart[]): string {
  return parts
    .map((part) => (part.key ? `${color.bold(part.key)} ${color.dim(part.text)}` : color.dim(part.text)))
    .join(color.dim(" · "));
}

function logHint(parts: readonly HintPart[]) {
  clack.log.info(formatHint(parts));
}

const hints = {
  confirm: [
    { key: "Enter", text: "confirm" },
    { key: "Esc", text: "cancel" },
  ],
  multiselect: [
    { key: "↑↓", text: "navigate" },
    { key: "Space", text: "toggle" },
    { key: "a", text: "all" },
    { key: "Enter", text: "confirm" },
    { key: "Esc", text: "cancel" },
  ],
  select: [
    { key: "↑↓", text: "navigate" },
    { key: "Enter", text: "select" },
    { key: "Esc", text: "cancel" },
  ],
  text: [
    { key: "Enter", text: "submit" },
    { key: "Esc", text: "cancel" },
  ],
} as const;

export async function confirm(params: Parameters<typeof clack.confirm>[0]): Promise<boolean> {
  assertCanPrompt(params.message);
  logHint(hints.confirm);
  return unwrap(await clack.confirm(params));
}

export async function text(params: Parameters<typeof clack.text>[0]): Promise<string> {
  assertCanPrompt(params.message);
  logHint(hints.text);
  return unwrap(await clack.text(params));
}

export async function select<T>(params: Parameters<typeof clack.select<T>>[0]): Promise<T> {
  assertCanPrompt(params.message);
  logHint(hints.select);
  return unwrap(await clack.select({ showInstructions: false, ...params }));
}

export async function multiselect<T>(params: Parameters<typeof clack.multiselect<T>>[0]): Promise<T[]> {
  assertCanPrompt(params.message);
  logHint(hints.multiselect);
  return unwrap(await clack.multiselect({ showInstructions: false, ...params }));
}

type OutputOptions = { output?: Writable };
type LogOptions = NonNullable<Parameters<typeof clack.log.message>[1]>;
type LogMethod = (message: string, options?: LogOptions) => void;
type MessageOptions = NonNullable<Parameters<typeof clack.intro>[1]>;
type NoteOptions = NonNullable<Parameters<typeof clack.note>[2]>;
type SpinnerOptions = NonNullable<Parameters<typeof clack.spinner>[0]>;

type Spinner = ReturnType<typeof clack.spinner>;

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
  return clack.spinner(routed(options));
}

export { group } from "@clack/prompts";
