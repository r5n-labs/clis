import type { Writable } from "node:stream";
import { stripVTControlCharacters } from "node:util";
import { isCI, S_BAR, S_STEP_CANCEL, S_STEP_ERROR, S_STEP_SUBMIT, unicode } from "@clack/prompts";
import { color, supportsColour } from "./util/color";

type SpinnerOutput = Writable & { columns?: number; isTTY?: boolean };

export type SpinnerOptions = { output?: SpinnerOutput };

export type Spinner = {
  start(message?: string): void;
  message(message?: string): void;
  stop(message?: string): void;
  cancel(message?: string): void;
  error(message?: string): void;
  clear(): void;
  readonly isCancelled: boolean;
};

const FRAMES = unicode ? ["◒", "◐", "◓", "◑"] : ["•", "o", "O", "0"];
const FRAME_INTERVAL_MS = 80;
const FRAMES_PER_DOT = 8;
const MAX_DOTS = 3;
const ELLIPSIS = "...";
const CLEAR_LINE = "\r\x1b[K";
const DEFAULT_COLUMNS = 80;
const LINE_BREAKS = /\s*\n\s*/g;

const running = new Set<Spinner>();

export function failRunningSpinners(): void {
  for (const spinner of [...running]) spinner.error();
}

export function createSpinner({ output = process.stdout }: SpinnerOptions = {}): Spinner {
  const animated = output.isTTY === true && !isCI();
  const colour = supportsColour(output);
  let label = "";
  let tick = 0;
  let cancelled = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const write = (text: string): void => {
    output.write(animated || colour ? text : stripVTControlCharacters(text));
  };
  const draw = (): void => {
    const frame = color.magenta(FRAMES[tick % FRAMES.length] ?? "");
    const dots = ".".repeat(Math.floor(tick / FRAMES_PER_DOT) % (MAX_DOTS + 1));
    const line = `${frame}  ${label.replace(LINE_BREAKS, " ")}${dots}`;
    write(`${CLEAR_LINE}${Bun.sliceAnsi(line, 0, (output.columns || DEFAULT_COLUMNS) - 1)}`);
    tick += 1;
  };
  const show = (): void => (animated ? draw() : write(`${color.magenta(FRAMES[0] ?? "")}  ${label}${ELLIPSIS}\n`));
  const halt = (): boolean => {
    clearInterval(timer);
    return running.delete(spinner);
  };
  const finish = (symbol: string, message: string): void => {
    if (halt()) write(`${animated ? CLEAR_LINE : ""}${symbol}  ${message}\n`);
  };

  const spinner: Spinner = {
    cancel(message = label) {
      cancelled = running.has(spinner) || cancelled;
      finish(color.red(S_STEP_CANCEL), message);
    },
    clear() {
      if (halt() && animated) write(CLEAR_LINE);
    },
    error(message = label) {
      finish(color.red(S_STEP_ERROR), message);
    },
    get isCancelled() {
      return cancelled;
    },
    message(message = label) {
      const next = trimDots(message);
      if (next === label) return;
      label = next;
      if (running.has(spinner) && !animated) show();
    },
    start(message = "") {
      spinner.clear();
      cancelled = false;
      label = trimDots(message);
      tick = 0;
      running.add(spinner);
      write(`${color.gray(S_BAR)}\n`);
      show();
      if (!animated) return;
      timer = setInterval(draw, FRAME_INTERVAL_MS);
      timer.unref();
    },
    stop(message = label) {
      finish(color.green(S_STEP_SUBMIT), message);
    },
  };
  return spinner;
}

function trimDots(text: string): string {
  return text.replace(/\.+$/, "");
}
