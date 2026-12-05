import { jsonMode } from "../json-mode";

const DISABLED_FORCE_COLOR_VALUES: ReadonlySet<string> = new Set(["0", "false"]);

export function supportsColour(stream: { isTTY?: boolean } | undefined): boolean {
  if (process.env.NO_COLOR) return false;
  const force = process.env.FORCE_COLOR;
  if (force !== undefined) return !DISABLED_FORCE_COLOR_VALUES.has(force);
  return stream?.isTTY === true;
}

const isColorEnabled = supportsColour(process.stdout);

const RESET = "\x1b[0m";
const BASIC_FOREGROUND = {
  black: "\x1b[30m",
  blue: "\x1b[34m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
  green: "\x1b[32m",
  magenta: "\x1b[35m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
} as const;

const colorize = (code: string) => (text: string) =>
  isColorEnabled && !jsonMode.active ? `${code}${text}${RESET}` : text;

const isWellFormed = (code: string) => [...code].every((char) => char === "\x1b" || char >= " ");

const foreground = (name: keyof typeof BASIC_FOREGROUND) => {
  const code = Bun.color(name, "ansi");
  return colorize(code && isWellFormed(code) ? code : BASIC_FOREGROUND[name]);
};

export const color = {
  bgCyan: colorize("\x1b[46m"),
  black: foreground("black"),
  blue: foreground("blue"),
  bold: colorize("\x1b[1m"),
  cyan: foreground("cyan"),
  dim: colorize("\x1b[2m"),
  gray: foreground("gray"),
  green: foreground("green"),
  italic: colorize("\x1b[3m"),
  magenta: foreground("magenta"),
  red: foreground("red"),
  underline: colorize("\x1b[4m"),
  yellow: foreground("yellow"),
};
