import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { renderScreen } from "../../testing";

export const DEMO_CLI = `${import.meta.dir}/../fixtures/demo-cli.ts`;
export const FAILURE_THEN_LATE_THROW = `${import.meta.dir}/../fixtures/failure-then-late-throw.ts`;
export const GUIDED_CLI = `${import.meta.dir}/../fixtures/guided-cli.ts`;
export const QUESTIONS_CLI = `${import.meta.dir}/../fixtures/questions-cli.ts`;
export const STARTUP_FAILURE = `${import.meta.dir}/../fixtures/startup-failure.ts`;
export const TIERS_CLI = `${import.meta.dir}/../fixtures/tiers-cli.ts`;
export const UNFINISHED = `${import.meta.dir}/../fixtures/unfinished.ts`;

const CLI_TIMEOUT_MS = 10_000;
const JSON_INDENT = 2;
const POLL_INTERVAL_MS = 20;
const SHELL = "/bin/sh";
const STDIN_FROM_NULL_SCRIPT = 'exec "$@" < /dev/null';
const IGNORE_HANG_UP_SCRIPT = `trap "" HUP; exec "$@"`;
const STDERR_TO_NULL_SCRIPT = 'exec "$@" 2> /dev/null';
const READER_SCRIPTS = {
  stderr:
    'status="$1"; reader="$2"; shift 2; { { "$@"; echo "$?" > "$status"; } 2>&1 >&3 | sh -c "$reader" >&2; } 3>&1',
  stdout: 'status="$1"; reader="$2"; shift 2; { "$@"; echo "$?" > "$status"; } | sh -c "$reader"',
} as const;
const TERMINAL_COLUMNS = 100;
const TERMINAL_ROWS = 60;

export type DemoResult = { exitCode: number; stdout: string; stderr: string };
type ChildExit = { exitCode: number | null; signalCode?: NodeJS.Signals | number };

function exitCodeOf({ exitCode, signalCode }: ChildExit): number {
  if (exitCode !== null) return exitCode;
  throw new Error(`The child process was ended by ${signalCode ?? "an unknown signal"}`);
}

export function demo(argv: readonly string[], env: Record<string, string> = {}): DemoResult {
  return runScript(DEMO_CLI, argv, env);
}

export function demoWithStdoutFile(argv: readonly string[]): DemoResult {
  const directory = mkdtempSync(join(tmpdir(), "r5n-core-stdout-"));
  const path = join(directory, "stdout.txt");
  try {
    const child = spawnScript(DEMO_CLI, argv, {}, Bun.file(path));
    return { exitCode: exitCodeOf(child), stderr: child.stderr.toString(), stdout: readFileSync(path, "utf8") };
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

export function demoIntoReader(
  argv: readonly string[],
  reader: string,
  stream: keyof typeof READER_SCRIPTS = "stdout",
): DemoResult {
  const directory = mkdtempSync(join(tmpdir(), "r5n-core-pipe-"));
  const status = join(directory, "status");
  try {
    const { FORCE_COLOR: _force, NO_COLOR: _noColor, ...inherited } = process.env;
    const { stderr, stdout } = Bun.spawnSync({
      cmd: [SHELL, "-c", READER_SCRIPTS[stream], SHELL, status, reader, process.execPath, DEMO_CLI, ...argv],
      env: inherited,
      stderr: "pipe",
      stdin: "ignore",
      timeout: CLI_TIMEOUT_MS,
    });
    return { exitCode: Number(readFileSync(status, "utf8")), stderr: stderr.toString(), stdout: stdout.toString() };
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

export function demoWithStdin(argv: readonly string[], stdin: string): DemoResult {
  const child = spawnScript(DEMO_CLI, argv, {}, "pipe", Buffer.from(stdin));
  return { exitCode: exitCodeOf(child), stderr: child.stderr.toString(), stdout: child.stdout.toString() };
}

export function runScript(
  script: string,
  argv: readonly string[],
  env: Record<string, string> = {},
  cwd?: string,
): DemoResult {
  const child = spawnScript(script, argv, env, "pipe", "ignore", cwd);
  return { exitCode: exitCodeOf(child), stderr: child.stderr.toString(), stdout: child.stdout.toString() };
}

export function guided(argv: readonly string[], env: Record<string, string> = {}, cwd?: string): DemoResult {
  return runScript(GUIDED_CLI, argv, env, cwd);
}

export function tiers(argv: readonly string[]): DemoResult {
  return runScript(TIERS_CLI, argv);
}

function spawnScript<Out extends "pipe" | Bun.BunFile>(
  script: string,
  argv: readonly string[],
  env: Record<string, string>,
  stdout: Out,
  stdin: "ignore" | Uint8Array = "ignore",
  cwd?: string,
) {
  const { FORCE_COLOR: _force, NO_COLOR: _noColor, ...inherited } = process.env;
  return Bun.spawnSync({
    cmd: [process.execPath, script, ...argv],
    cwd,
    env: { ...inherited, ...env },
    stderr: "pipe",
    stdin,
    stdout,
    timeout: CLI_TIMEOUT_MS,
  });
}

export function jsonDocument(value: unknown): string {
  return `${JSON.stringify(value, null, JSON_INDENT)}\n`;
}

export type DemoTerminal = {
  output(): string;
  raw(): string;
  screen(): string[];
  waitFor(text: string, occurrence?: number): Promise<void>;
  press(keys: string): void;
  hangUp(): void;
  exited(): Promise<number>;
};

export type TerminalOptions = {
  columns?: number;
  env?: Record<string, string>;
  ignoreHangUp?: boolean;
  script?: string;
  stderrToNull?: boolean;
  stdinFromNull?: boolean;
  term?: string;
};

export function demoInTerminal(
  argv: readonly string[],
  {
    columns = TERMINAL_COLUMNS,
    env: extra = {},
    ignoreHangUp = false,
    script: cli = DEMO_CLI,
    stderrToNull = false,
    stdinFromNull = false,
    term,
  }: TerminalOptions = {},
): DemoTerminal {
  const decoder = new TextDecoder();
  let raw = "";
  const terminal = new Bun.Terminal({
    cols: columns,
    data: (_terminal, data) => {
      raw += decoder.decode(data, { stream: true });
    },
    rows: TERMINAL_ROWS,
  });
  const { FORCE_COLOR: _force, NO_COLOR: _noColor, ...inherited } = process.env;
  const command = [process.execPath, cli, ...argv];
  const scripts = [
    [stdinFromNull, STDIN_FROM_NULL_SCRIPT],
    [ignoreHangUp, IGNORE_HANG_UP_SCRIPT],
    [stderrToNull, STDERR_TO_NULL_SCRIPT],
  ] as const;
  const script = scripts.find(([enabled]) => enabled)?.[1];
  const cmd = script === undefined ? command : [SHELL, "-c", script, SHELL, ...command];
  const env = { ...inherited, ...(term === undefined ? { NO_COLOR: "1" } : { TERM: term }), ...extra };
  const child = Bun.spawn(cmd, { env, terminal });
  const output = () => stripVTControlCharacters(raw);

  return {
    exited: async () => {
      const timeout = setTimeout(() => child.kill(), CLI_TIMEOUT_MS);
      const code = await child.exited;
      clearTimeout(timeout);
      terminal.close();
      return code;
    },
    hangUp: () => terminal.close(),
    output,
    raw: () => raw,
    screen: () => renderScreen(raw, { columns, rows: TERMINAL_ROWS }),
    press: (keys) => {
      terminal.write(keys);
    },
    waitFor: async (text, occurrence = 1) => {
      const deadline = Date.now() + CLI_TIMEOUT_MS;
      while (output().split(text).length <= occurrence) {
        if (Date.now() > deadline) throw new Error(`Timed out waiting for "${text}" in:\n${output()}`);
        await Bun.sleep(POLL_INTERVAL_MS);
      }
    },
  };
}
