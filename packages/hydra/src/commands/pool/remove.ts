import { color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { homeOf } from "../../home";
import { readScaleSetRecords, writeScaleSetRecords } from "../../pools/scale-sets";
import { liveSlotCount, SCALE_SET_HINT, scaleSetClient } from "./shared";

const removePositionals = positionals({ pool: { description: "Pool to remove", required: true } });

type RemoveCtx = Ctx<Record<string, never>, typeof removePositionals>;

export class PoolRemoveCommand extends BaseCommand {
  name = "remove";
  description = "Remove a pool and delete its scale set";
  positionals = removePositionals;

  async execute(ctx: RemoveCtx) {
    validateKnownArgs(ctx.args, this.args, "Run 'hydra pool remove --help' for supported options");
    const name = ctx.positionals.pool;
    const home = homeOf(ctx.config);
    const pools = ctx.config.get("pools") ?? {};
    const pool = pools[name];
    const records = readScaleSetRecords(home);
    const scaleSet = records[name];
    if (!pool && !scaleSet) throw new Exit(`No pool is named ${name}`);

    const live = liveSlotCount(ctx.config, name);
    if (live > 0) {
      throw new Exit(`Pool ${name} still has ${live} slot(s) in the ledger`, "Drain the pool and let its jobs finish");
    }

    const lines: string[] = [];
    if (scaleSet) {
      const url = pool?.url;
      if (url === undefined) {
        throw new Exit(`Pool ${name} has a scale set but no settings`, "Add the pool again, then remove it");
      }
      let outcome: string;
      try {
        outcome = await scaleSetClient(ctx.config, url).deleteScaleSet(scaleSet.id);
      } catch (error) {
        throw new Exit((error as Error).message, SCALE_SET_HINT);
      }
      const { [name]: _removed, ...kept } = records;
      writeScaleSetRecords(home, kept);
      lines.push(
        outcome === "gone"
          ? `Scale set ${scaleSet.name} (id ${scaleSet.id}) was already gone`
          : `Deleted scale set ${scaleSet.name} (id ${scaleSet.id})`,
      );
    }
    const { [name]: _pool, ...rest } = pools;
    ctx.config.set("pools", rest);
    log.success([`Removed pool ${color.bold(name)}`, ...lines].join("\n"));
  }
}
