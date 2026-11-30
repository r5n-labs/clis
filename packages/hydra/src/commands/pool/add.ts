import { args, color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import { isFleetId, isPoolName } from "../../config/pool-schema";
import { NO_CEILING } from "../../config/pools";
import { createScaleSet, hostIdFrom, validPool } from "./shared";

const addArgs = args({
  allowWeakerIsolation: { description: "Let a secret-bearing pool use a user-space kernel driver", type: "boolean" },
  ceiling: { description: `Most jobs the pool runs at once, or ${NO_CEILING}`, type: "string" },
  cpus: { description: "Virtual CPUs per guest", type: "number" },
  demand: { description: "Where demand comes from: scaleset or poll", type: "string" },
  diskGib: { description: "Disk per guest in GiB", type: "number" },
  docker: { description: "Docker the jobs need: none, limited or full", type: "string" },
  driver: { description: "Slot driver, or auto (default)", type: "string" },
  fleet: { description: "Fleet id to set when config.json has none", type: "string" },
  foreignArch: { description: "The jobs run binaries built for another architecture", type: "boolean" },
  guestOs: { description: "Guest operating system: linux or macos", type: "string" },
  guiSession: { description: "The runner needs a desktop session", type: "boolean" },
  host: { description: "This host's id in the scale set name (default: from the host name)", type: "string" },
  labels: { description: "The pool's full label set, comma-separated", type: "string" },
  maxJobMinutes: { description: "Longest a job may run, in minutes", type: "number" },
  memoryMib: { description: "Memory per guest in MiB", type: "number" },
  priority: { description: "Priority from 0 to 100", type: "number" },
  runnerGroup: { description: "The organisation runner group the pool's runners join", type: "string" },
  secretBearing: { description: "The jobs may hold secrets", type: "boolean" },
  url: { description: "https://github.com/<org> or https://github.com/<owner>/<repo>", type: "string" },
});

const addPositionals = positionals({ pool: { description: "Name of the new pool", required: true } });

type AddCtx = Ctx<typeof addArgs, typeof addPositionals>;

const HELP = "Run 'hydra pool add --help' for the settings a pool takes";
const FLAGS = ["allowWeakerIsolation", "foreignArch", "guiSession", "secretBearing"] as const;

export class PoolAddCommand extends BaseCommand {
  name = "add";
  description = "Add a pool; a scale-set pool gets its scale set in its runner group";
  args = addArgs;
  positionals = addPositionals;

  async execute(ctx: AddCtx) {
    validateKnownArgs(ctx.args, addArgs, HELP);
    const name = ctx.positionals.pool;
    if (!isPoolName(name))
      throw new Exit(`"${name}" is not a valid pool name`, "Use lowercase words joined by hyphens");
    const pools = ctx.config.get("pools") ?? {};
    if (Object.hasOwn(pools, name)) {
      throw new Exit(`Pool ${name} already exists`, "hydra pool set changes it; hydra pool remove deletes it");
    }
    const fleet = fleetId(ctx);
    const pool = validPool(name, poolValue(ctx.args), HELP);
    const host = pool.demand === "scaleset" ? hostIdFrom(ctx.args.host) : undefined;

    const lines = [`Added pool ${color.bold(name)} (${pool.demand} demand)`];
    if (host !== undefined) lines.push(await createScaleSet(ctx.config, fleet, name, pool, host));
    if (!ctx.config.get("fleet")) ctx.config.set("fleet", { id: fleet });
    ctx.config.set("pools", { ...pools, [name]: pool });
    log.success(lines.join("\n"));
  }
}

function fleetId(ctx: AddCtx): string {
  const current = ctx.config.get("fleet")?.id;
  const requested = ctx.args.fleet;
  if (current !== undefined && requested !== undefined && requested !== current) {
    throw new Exit(`This home belongs to fleet ${current}`, "Leave out --fleet, or use another Hydra home");
  }
  const id = current ?? requested;
  if (id !== undefined && isFleetId(id)) return id;
  throw new Exit(
    id === undefined ? "This home has no fleet yet" : `"${id}" is not a valid fleet id`,
    "Name it with --fleet: lowercase letters and digits, at most 16 characters",
  );
}

function poolValue(options: AddCtx["args"]): Record<string, unknown> {
  const labels = options.labels?.split(",").map((label) => label.trim());
  const ceiling =
    options.ceiling === undefined || options.ceiling === NO_CEILING ? options.ceiling : Number(options.ceiling);
  const value: Record<string, unknown> = {
    ceiling,
    demand: options.demand,
    docker: options.docker,
    driver: options.driver ?? "auto",
    guestOs: options.guestOs,
    labels,
    maxJobMinutes: options.maxJobMinutes,
    priority: options.priority,
    resources: { cpus: options.cpus, diskGiB: options.diskGib, memoryMiB: options.memoryMib },
    runnerGroup: options.runnerGroup,
    url: options.url,
  };
  for (const flag of FLAGS) if (options[flag]) value[flag] = true;
  return Object.fromEntries(Object.entries(value).filter(([, setting]) => setting !== undefined));
}
