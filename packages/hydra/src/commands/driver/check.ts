import { color, Exit, log, positionals, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import {
  builtInDrivers,
  checkDriver,
  DRIVER_IDS,
  type DriverId,
  describeHost,
  driversFor,
  isDriverId,
  probeHost,
} from "../../drivers";
import { reportLines } from "./format";

const checkPositionals = positionals({
  driver: { description: "Driver to check (default: every driver for this host)" },
});

type CheckCtx = Ctx<Record<string, never>, typeof checkPositionals>;

export class DriverCheckCommand extends BaseCommand {
  name = "check";
  description = "Check whether this host can run a slot driver, with a fix for each finding";
  positionals = checkPositionals;

  async execute(ctx: CheckCtx) {
    validateKnownArgs(ctx.args, this.args, "Run 'hydra driver check --help' for supported options");
    const requested = ctx.positionals.driver;
    if (requested !== undefined && !isDriverId(requested)) {
      throw new Exit(`Unknown driver "${requested}"`, `Choose one of: ${DRIVER_IDS.join(", ")}`);
    }

    const facts = await probeHost();
    const ids: readonly DriverId[] = requested ? [requested] : facts.os ? driversFor(facts.os) : [];
    if (ids.length === 0) throw new Exit(`Hydra has no slot driver for ${facts.osName} hosts`);

    const drivers = builtInDrivers();
    const reports = [];
    for (const id of ids) reports.push(await checkDriver(id, facts, drivers));
    log.info([`${color.bold("Host")} ${describeHost(facts)}`, "", ...reports.flatMap(reportLines)].join("\n"));

    const unavailable = reports.filter((report) => report.status === "unavailable");
    if (unavailable.length === 0) return;
    throw new Exit(
      requested
        ? `${requested} is unavailable on this host`
        : `${unavailable.length} of ${reports.length} drivers are unavailable on this host`,
      "Each error above names its fix",
    );
  }
}
