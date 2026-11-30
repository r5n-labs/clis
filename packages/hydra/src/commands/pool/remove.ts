import { color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import type { RunnerScaleSet, ScaleSetClient, ScaleSetDeletion } from "../../github/scaleset";
import { homeOf } from "../../home";
import { readScaleSetRecords, type ScaleSetRecord, writeScaleSetRecords } from "../../pools/scale-sets";
import { SCALE_SET_HINT, scaleSetClient, unfinishedSlotCount } from "./shared";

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

    const unfinished = unfinishedSlotCount(ctx.config, name);
    if (unfinished > 0) {
      throw new Exit(
        `Pool ${name} still has ${unfinished} slot(s) in the ledger that have not ended`,
        "Drain the pool and let its jobs finish and its guests be destroyed",
      );
    }

    const lines: string[] = [];
    if (scaleSet) {
      const url = pool?.url;
      if (url === undefined) {
        throw new Exit(`Pool ${name} has a scale set but no settings`, "Add the pool again, then remove it");
      }
      const outcome = await deleteRecorded(scaleSetClient(ctx.config, url), scaleSet);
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

async function deleteRecorded(
  client: Pick<ScaleSetClient, "deleteScaleSet" | "getScaleSetById">,
  record: ScaleSetRecord,
): Promise<ScaleSetDeletion> {
  let current: RunnerScaleSet | undefined;
  try {
    current = await client.getScaleSetById(record.id);
  } catch (error) {
    throw new Exit((error as Error).message, SCALE_SET_HINT);
  }
  if (!current) return "gone";
  if (current.name !== record.name || current.runnerGroupId !== record.runnerGroupId) {
    throw new Exit(
      `Scale set ${record.id} is ${current.name} in runner group ${current.runnerGroupId}, not the recorded ${record.name} in runner group ${record.runnerGroupId}`,
      "Hydra deletes only the scale set it recorded; check ledger/scalesets.json",
    );
  }
  try {
    return await client.deleteScaleSet(record.id);
  } catch (error) {
    throw new Exit((error as Error).message, SCALE_SET_HINT);
  }
}
