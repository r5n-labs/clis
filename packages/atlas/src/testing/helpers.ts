import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type {
  ArgDefinitions,
  Command,
  CommandContext,
  InferArgs,
  InferPositionals,
  Output,
  PositionalDefinitions,
} from "@r5n/cli-core";
import { ConfigManager } from "@r5n/cli-core";
import type { AtlasCliState } from "../types";

export const CLI_ENTRY = join(import.meta.dir, "..", "cli.ts");

const CLI_TIMEOUT_MS = 20_000;
const JSON_INDENT = 2;

export type CliResult = { exitCode: number; stdout: string; stderr: string };

export type SpawnOptions = { cwd: string; home: string; env?: Record<string, string> };

export function cliEnv(home: string, overrides: Record<string, string> = {}): Record<string, string> {
  const { FORCE_COLOR: _force, NO_COLOR: _noColor, ...inherited } = process.env;
  return { ...inherited, ...overrides, HOME: home, NO_COLOR: "1" } as Record<string, string>;
}

export async function spawnAtlas(argv: readonly string[], options: SpawnOptions): Promise<CliResult> {
  const child = Bun.spawn([process.execPath, "--no-env-file", CLI_ENTRY, ...argv], {
    cwd: options.cwd,
    env: cliEnv(options.home, options.env),
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
    timeout: CLI_TIMEOUT_MS,
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stderr, stdout };
}

export function writeJson(path: string, data: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, JSON_INDENT)}\n`, "utf8");
}

export function writeText(path: string, body: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

export function stateConfig(root: string): ConfigManager<AtlasCliState> {
  return new ConfigManager<AtlasCliState>(join(root, "cli-state.json"), {});
}

export function testContext<TArgs extends ArgDefinitions, TPositionals extends PositionalDefinitions>(
  _command: Command<AtlasCliState, TArgs, TPositionals>,
  input: {
    args: InferArgs<TArgs>;
    positionals: InferPositionals<TPositionals>;
    config: ConfigManager<AtlasCliState>;
    json?: boolean;
  },
) {
  const results: unknown[] = [];
  const output: Output = {
    json: input.json ?? false,
    result: (data) => {
      results.push(data);
    },
  };
  const ctx: CommandContext<AtlasCliState, TArgs, TPositionals> = {
    args: input.args,
    cli: { bin: "atlas", name: "ATLAS" },
    config: input.config,
    interactive: false,
    json: input.json ?? false,
    output,
    positionals: input.positionals,
  };
  return { ctx, results };
}

export async function caught(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => undefined,
    (error: unknown) => error,
  );
}
