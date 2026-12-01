import type { Command, CommandContext, Output } from "../command";
import { isExitCode, MAX_EXIT_CODE, SUCCESS_EXIT_CODE } from "../exit";
import { formatJson, withJsonMode, writeStdout } from "../runtime";
import type { ParsedArgs } from "../util/mri-utils";
import type { CliRuntime } from "./types";

export type TrackedOutput = Output & { emitted(): boolean };

export type ContextInput = {
  args: ParsedArgs;
  positionals: Record<string, string | string[] | undefined>;
  interactive: boolean;
  json: boolean;
};

export function createOutput(json: boolean): TrackedOutput {
  let emitted = false;

  return {
    emitted: () => emitted,
    json,
    result(data, render) {
      if (emitted) throw new Error("ctx.output.result was called more than once; a command emits one result");
      const text = serialise(json, data, render);
      emitted = true;
      if (text !== undefined) writeStdout(text);
    },
  };
}

function serialise<T>(json: boolean, data: T, render: ((data: T) => string) | undefined): string | undefined {
  if (json) return formatJson(data);
  return render ? `${render(data)}\n` : undefined;
}

export function buildContext<TConfig extends object>(
  cli: CliRuntime<TConfig>,
  input: ContextInput,
  output: Output,
): CommandContext<TConfig> {
  return {
    args: input.args,
    cli: cli.info,
    config: cli.config,
    interactive: input.interactive,
    json: input.json,
    output,
    positionals: input.positionals as CommandContext<TConfig>["positionals"],
  };
}

export async function invoke<TConfig extends object>(
  command: Command<TConfig>,
  path: string,
  ctx: CommandContext<TConfig>,
  output: TrackedOutput,
): Promise<number> {
  const code = await withJsonMode(ctx.json, async () => {
    const result = await command.run?.(ctx);
    return typeof result === "number" ? returnedExitCode(path, result) : SUCCESS_EXIT_CODE;
  });
  if (ctx.json && !output.emitted()) {
    throw new Error(`${path} finished in JSON mode without calling ctx.output.result`);
  }
  return code;
}

function returnedExitCode(path: string, value: number): number {
  if (isExitCode(value)) return value;
  throw new Error(`${path} returned ${value}, which is not an exit code from ${SUCCESS_EXIT_CODE} to ${MAX_EXIT_CODE}`);
}
