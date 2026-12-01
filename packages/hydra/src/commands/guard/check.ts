import { color, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { type GuardFinding, guardFindings, type PoolSnapshot } from "../../guard";
import { homeOf } from "../../home";
import { findingLines, guardedPools, ledgerRunners, readRecordOrExit, readSnapshots, snapshotLines } from "./shared";

export type PoolGuardCheck = Omit<PoolSnapshot, "runners"> & { findings: GuardFinding[]; ok: boolean; pool: string };

export type GuardCheck = { ok: boolean; pools: PoolGuardCheck[]; recordedAt: string };

export const guardCheck = defineCommand({
  name: "check",
  description: "Compare each pool's runner group or repository and the fork pull request policy with the guard record",
  json: true,
  examples: ["hydra guard check", "hydra guard check --json"],
  run: async (ctx) => {
    const pools = guardedPools(ctx.config);
    const record = readRecordOrExit(homeOf(ctx.config));
    if (!record) {
      throw new Exit(
        "This home has no guard record",
        "Run hydra guard record once the runner groups and policies are as they should be",
      );
    }
    const snapshots = await readSnapshots(ctx.config, pools);
    const minted = ledgerRunners(ctx.config);

    const checked = Object.entries(pools).flatMap(([pool, config]): PoolGuardCheck[] => {
      const snapshot = snapshots[pool];
      if (!snapshot) return [];
      const findings = guardFindings({ baseline: record.pools[pool], config, minted, snapshot });
      const { runners: _runners, ...settings } = snapshot;
      return [{ ...settings, findings, ok: findings.length === 0, pool }];
    });
    const differing = checked.filter((pool) => !pool.ok).length;
    const check: GuardCheck = { ok: differing === 0, pools: checked, recordedAt: record.recordedAt };
    if (!ctx.json) log.info(checkText(check));
    ctx.output.result(check);

    if (check.ok) return;
    throw new Exit(
      `${differing} pool(s) differ from the guard record`,
      "Put the settings back, or run hydra guard record to accept them; hydra serve gives such a pool no new jobs",
    );
  },
});

function checkText(check: GuardCheck): string {
  const pools = check.pools.flatMap((pool) => [
    `${pool.ok ? color.green("✓") : color.red("✗")} ${color.bold(pool.pool)}`,
    ...snapshotLines(pool),
    ...findingLines(pool.findings),
  ]);
  return [color.dim(`Guard recorded at ${check.recordedAt}`), ...pools].join("\n");
}
