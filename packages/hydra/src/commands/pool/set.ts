import { args, color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { NO_CEILING } from "../../config/pools";
import { createScaleSet, hostIdFrom, validPool } from "./shared";

const setArgs = args({
  ceiling: { description: `Most jobs the pool runs at once, or ${NO_CEILING}`, type: "string" },
  demand: { description: "Where demand comes from: scaleset or poll", type: "string" },
  host: { description: "This host's id in a new scale set's name (default: from the host name)", type: "string" },
});

const setPositionals = positionals({ pool: { description: "Pool to change", required: true } });

type SetCtx = Ctx<typeof setArgs, typeof setPositionals>;

const HELP = "Run 'hydra pool set --help' for the settings it changes";

export class PoolSetCommand extends BaseCommand {
  name = "set";
  description = "Change a pool's demand source or ceiling";
  args = setArgs;
  positionals = setPositionals;

  async execute(ctx: SetCtx) {
    validateKnownArgs(ctx.args, setArgs, HELP);
    const name = ctx.positionals.pool;
    const pools = ctx.config.get("pools") ?? {};
    const current = pools[name];
    const fleet = ctx.config.get("fleet")?.id;
    if (!current || fleet === undefined) throw new Exit(`No pool is named ${name}`, "hydra pool add creates one");
    const { ceiling, demand } = ctx.args;
    if (ceiling === undefined && demand === undefined) throw new Exit("Name a change", "Use --demand or --ceiling");

    const pool = validPool(
      name,
      {
        ...current,
        ...(demand === undefined ? {} : { demand }),
        ...(ceiling === undefined ? {} : { ceiling: ceiling === NO_CEILING ? ceiling : Number(ceiling) }),
      },
      HELP,
    );
    const lines = [`Pool ${color.bold(name)} takes ${pool.demand} demand with a ceiling of ${pool.ceiling}`];
    if (pool.demand === "scaleset") {
      lines.push(await createScaleSet(ctx.config, fleet, name, pool, hostIdFrom(ctx.args.host)));
    }
    if (pool.demand === "poll" && current.demand === "scaleset") {
      lines.push(color.dim("Its scale set stays registered; hydra pool remove deletes it"));
    }
    ctx.config.set("pools", { ...pools, [name]: pool });
    log.success(lines.join("\n"));
  }
}
