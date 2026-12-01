import type { ConfigManager, InferArgs } from "@r5n/cli-core";
import { roll } from "../../src/commands/roll";
import type { rollArgs } from "../../src/commands/roll-output";
import type { SisyphusConfig } from "../../src/types";
import { testContext } from "./context";

export type RollArgs = InferArgs<typeof rollArgs>;

const DEFAULT_ROLL_ARGS: RollArgs = {
  abort: false,
  keep: false,
  noCommit: false,
  preview: false,
  publishOnly: false,
  resume: false,
  yes: true,
};

export async function runRoll(
  config: ConfigManager<SisyphusConfig>,
  args: Partial<RollArgs> = {},
): Promise<number | undefined> {
  const { ctx } = testContext(roll, { args: { ...DEFAULT_ROLL_ARGS, ...args }, config, positionals: {} });
  return (await roll.run?.(ctx)) ?? undefined;
}

export type RollJsonOutcome = { reports: Record<string, unknown>[]; error: unknown; exitCode?: number };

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
  const outcome = await roll.run?.(ctx).then(
    (exitCode) => ({ error: null, exitCode: exitCode ?? undefined }),
    (failure: unknown) => ({ error: failure, exitCode: undefined }),
  );
  return { error: outcome?.error ?? null, exitCode: outcome?.exitCode, reports: results as Record<string, unknown>[] };
}
