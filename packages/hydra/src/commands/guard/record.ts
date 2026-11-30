import { color, Exit, log, validateKnownArgs } from "@r5n/cli-core";
import { safeDetail } from "../../alerts/text";
import { BaseCommand, type Ctx } from "../../base-command";
import { baselineOf, type PoolBaseline, publicAccess, scopeName, settingChanges, writeGuardRecord } from "../../guard";
import { homeOf } from "../../home";
import { findingLines, guardedPools, ledgerRunners, readRecordOrExit, readSnapshots, snapshotLines } from "./shared";

type RecordCtx = Ctx;

export class GuardRecordCommand extends BaseCommand {
  name = "record";
  description =
    "Record each pool's runner group or repository, the fork pull request policy and the runners Hydra did not mint";

  async execute(ctx: RecordCtx) {
    validateKnownArgs(ctx.args, this.args, "Run 'hydra guard record --help' for supported options");
    const pools = guardedPools(ctx.config);
    const home = homeOf(ctx.config);
    const previous = readRecordOrExit(home);
    const snapshots = await readSnapshots(ctx.config, pools);

    const missing = Object.entries(snapshots).flatMap(([pool, { scope }]) =>
      scope.kind === "org" && !scope.group ? [`pool ${pool}: ${scopeName(scope)} does not exist`] : [],
    );
    if (missing.length > 0) {
      throw new Exit(missing.join("\n"), "Create the runner group, or name an existing one in the pool's runnerGroup");
    }
    const open = Object.entries(pools).flatMap(([pool, config]) => {
      const snapshot = snapshots[pool];
      return snapshot ? publicAccess(config, snapshot.scope).map((finding) => `pool ${pool}: ${finding.detail}`) : [];
    });
    if (open.length > 0) {
      throw new Exit(
        open.join("\n"),
        "Refuse public repositories for that runner group or repository, or keep secrets out of the pool",
      );
    }

    const minted = ledgerRunners(ctx.config);
    const baselines: Record<string, PoolBaseline> = {};
    const lines = [`Recorded the guard for ${Object.keys(snapshots).length} pool(s)`];
    for (const [pool, snapshot] of Object.entries(snapshots)) {
      const baseline = baselineOf(snapshot, minted);
      baselines[pool] = baseline;
      const before = previous?.pools[pool];
      const accepted = before?.url === baseline.url ? settingChanges(before, snapshot) : [];
      lines.push(color.bold(pool), ...snapshotLines(baseline), ...acceptedLines(baseline), ...changeLines(accepted));
    }
    writeGuardRecord(home, { pools: baselines, recordedAt: new Date().toISOString() });
    log.success(lines.join("\n"));
  }
}

function acceptedLines(baseline: PoolBaseline): string[] {
  const runners = baseline.acceptedRunners;
  if (runners.length === 0) return [];
  return [
    color.yellow(`  accepted ${runners.length} runner(s) Hydra did not mint:`),
    ...runners.map((runner) => color.dim(`      ${runner.id} ${safeDetail(runner.name)}`)),
  ];
}

function changeLines(changes: ReturnType<typeof settingChanges>): string[] {
  if (changes.length === 0) return [];
  return [color.yellow("  accepted these changes since the last record:"), ...findingLines(changes, color.yellow("!"))];
}
