import type { ConfigManager, InferArgs } from "@r5n/cli-core";
import { roll } from "../../src/commands/roll";
import type { rollArgs } from "../../src/commands/roll-output";
import type { SisyphusConfig } from "../../src/types";
import { runCommand, testContext } from "./context";

export type RollArgs = InferArgs<typeof rollArgs>;

const DEFAULT_ROLL_ARGS: RollArgs = {
  abort: false,
  noCommit: false,
  preview: false,
  publishOnly: false,
  resume: false,
  yes: true,
};

export async function runRoll(config: ConfigManager<SisyphusConfig>, args: Partial<RollArgs> = {}): Promise<void> {
  await runCommand(roll, { args: { ...DEFAULT_ROLL_ARGS, ...args }, config, positionals: {} });
}

export type RollJsonOutcome = { reports: Record<string, unknown>[]; error: unknown };

export async function runRollJson(
  config: ConfigManager<SisyphusConfig>,
  args: Partial<RollArgs> = {},
): Promise<RollJsonOutcome> {
  const { ctx, results } = testContext(roll, {
    args: { ...DEFAULT_ROLL_ARGS, ...args },
    config,
    json: true,
    positionals: {},
  });
  const error = await roll.run?.(ctx).then(
    () => null,
    (failure: unknown) => failure,
  );
  return { error, reports: results as Record<string, unknown>[] };
}
