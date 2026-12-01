import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

export const DEMO_CLI = `${import.meta.dir}/../fixtures/demo-cli.ts`;
export const STARTUP_FAILURE = `${import.meta.dir}/../fixtures/startup-failure.ts`;

const CLI_TIMEOUT_MS = 10_000;
const JSON_INDENT = 2;
const POLL_INTERVAL_MS = 20;
const SHELL = "/bin/sh";
const STDIN_FROM_NULL_SCRIPT = 'exec "$@" < /dev/null';
const CLOSING_PIPE_SCRIPT = 'status="$1"; reader="$2"; shift 2; { "$@"; echo "$?" > "$status"; } | sh -c "$reader"';
const TERMINAL_COLUMNS = 100;
const TERMINAL_ROWS = 60;

export type DemoResult = { exitCode: number; stdout: string; stderr: string };

export function demo(argv: readonly string[], env: Record<string, string> = {}): DemoResult {
  return runScript(DEMO_CLI, argv, env);
}

export function demoWithStdoutFile(argv: readonly string[]): DemoResult {
  const directory = mkdtempSync(join(tmpdir(), "r5n-core-stdout-"));
  const path = join(directory, "stdout.txt");
  try {
    const { exitCode, stderr } = spawnScript(DEMO_CLI, argv, {}, Bun.file(path));
    return { exitCode, stderr: stderr.toString(), stdout: readFileSync(path, "utf8") };
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

export function demoIntoClosingPipe(argv: readonly string[], reader: string): Omit<DemoResult, "stdout"> {
  const directory = mkdtempSync(join(tmpdir(), "r5n-core-pipe-"));
  const status = join(directory, "status");
  try {
    const { FORCE_COLOR: _force, NO_COLOR: _noColor, ...inherited } = process.env;
    const { stderr } = Bun.spawnSync({
      cmd: [SHELL, "-c", CLOSING_PIPE_SCRIPT, SHELL, status, reader, process.execPath, DEMO_CLI, ...argv],
      env: inherited,
      stderr: "pipe",
      stdin: "ignore",
      stdout: "ignore",
      timeout: CLI_TIMEOUT_MS,
    });
    return { exitCode: Number(readFileSync(status, "utf8")), stderr: stderr.toString() };
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

export function runScript(script: string, argv: readonly string[], env: Record<string, string> = {}): DemoResult {
  const { exitCode, stderr, stdout } = spawnScript(script, argv, env, "pipe");
  return { exitCode, stderr: stderr.toString(), stdout: stdout.toString() };
}

function spawnScript<Out extends "pipe" | Bun.BunFile>(
  script: string,
  argv: readonly string[],
  env: Record<string, string>,
  stdout: Out,
) {
  const { FORCE_COLOR: _force, NO_COLOR: _noColor, ...inherited } = process.env;
  return Bun.spawnSync({
    cmd: [process.execPath, script, ...argv],
    env: { ...inherited, ...env },
    stderr: "pipe",
    stdin: "ignore",
    stdout,
    timeout: CLI_TIMEOUT_MS,
  });
}

export function jsonDocument(value: unknown): string {
  return `${JSON.stringify(value, null, JSON_INDENT)}\n`;
}

export type DemoTerminal = {
  output(): string;
  waitFor(text: string, occurrence?: number): Promise<void>;
  press(keys: string): void;
  exited(): Promise<number>;
};

export type TerminalOptions = { stdinFromNull?: boolean };

export function demoInTerminal(argv: readonly string[], { stdinFromNull = false }: TerminalOptions = {}): DemoTerminal {
  const decoder = new TextDecoder();
  let raw = "";
  const terminal = new Bun.Terminal({
    cols: TERMINAL_COLUMNS,
    data: (_terminal, data) => {
      raw += decoder.decode(data);
    },
    rows: TERMINAL_ROWS,
  });
  const { FORCE_COLOR: _force, ...inherited } = process.env;
  const command = [process.execPath, DEMO_CLI, ...argv];
  const cmd = stdinFromNull ? [SHELL, "-c", STDIN_FROM_NULL_SCRIPT, SHELL, ...command] : command;
  const child = Bun.spawn(cmd, { env: { ...inherited, NO_COLOR: "1" }, terminal });
  const output = () => stripVTControlCharacters(raw);

  return {
    exited: async () => {
      const timeout = setTimeout(() => child.kill(), CLI_TIMEOUT_MS);
      const code = await child.exited;
      clearTimeout(timeout);
      terminal.close();
      return code;
    },
    output,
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
