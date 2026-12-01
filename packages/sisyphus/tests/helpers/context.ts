import type {
  ArgDefinitions,
  Command,
  CommandContext,
  ConfigManager,
  InferArgs,
  InferPositionals,
  Output,
  PositionalDefinitions,
} from "@r5n/cli-core";
import type { SisyphusConfig } from "../../src/types";

export type TestContextInput<TArgs extends ArgDefinitions, TPositionals extends PositionalDefinitions> = {
  args: InferArgs<TArgs>;
  positionals: InferPositionals<TPositionals>;
  config: ConfigManager<SisyphusConfig>;
  interactive?: boolean;
  json?: boolean;
};

export function testContext<TArgs extends ArgDefinitions, TPositionals extends PositionalDefinitions>(
  _command: Command<SisyphusConfig, TArgs, TPositionals>,
  input: TestContextInput<TArgs, TPositionals>,
) {
  const results: unknown[] = [];
  const output: Output = {
    json: input.json ?? false,
    result: (data) => {
      results.push(data);
    },
  };
  const ctx: CommandContext<SisyphusConfig, TArgs, TPositionals> = {
    args: input.args,
    cli: { bin: "sis", name: "SISYPHUS", version: "0.0.0-test" },
    config: input.config,
    interactive: input.interactive ?? false,
    json: input.json ?? false,
    output,
    positionals: input.positionals,
  };
  return { ctx, results };
}

export async function runCommand<TArgs extends ArgDefinitions, TPositionals extends PositionalDefinitions>(
  command: Command<SisyphusConfig, TArgs, TPositionals>,
  input: TestContextInput<TArgs, TPositionals>,
): Promise<unknown[]> {
  const { ctx, results } = testContext(command, input);
  if (!command.run) throw new Error(`Command ${command.name} has no run function`);
  await command.run(ctx);
  return results;
}
