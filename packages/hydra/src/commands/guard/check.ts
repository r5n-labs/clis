import { color, Exit, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import { guardFindings } from "../../guard";
import { homeOf } from "../../home";
import { findingLines, guardedPools, ledgerRunners, readRecordOrExit, readSnapshots, snapshotLines } from "./shared";

export const guardCheck = defineCommand({
  name: "check",
  description: "Compare each pool's runner group or repository and the fork pull request policy with the guard record",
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

    const lines = [color.dim(`Guard recorded at ${record.recordedAt}`)];
    let differing = 0;
    for (const [pool, config] of Object.entries(pools)) {
      const snapshot = snapshots[pool];
      if (!snapshot) continue;
      const findings = guardFindings({ baseline: record.pools[pool], config, minted, snapshot });
      if (findings.length > 0) differing++;
      const mark = findings.length === 0 ? color.green("✓") : color.red("✗");
      lines.push(`${mark} ${color.bold(pool)}`, ...snapshotLines(snapshot), ...findingLines(findings));
    }
    log.info(lines.join("\n"));
    if (differing === 0) return;
    throw new Exit(
      `${differing} pool(s) differ from the guard record`,
      "Put the settings back, or run hydra guard record to accept them; hydra serve gives such a pool no new jobs",
    );
  },
});
