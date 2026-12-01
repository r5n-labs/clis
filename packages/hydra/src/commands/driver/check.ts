import { color, Exit, log, positionals } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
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

export const driverCheck = defineCommand({
  name: "check",
  description: "Check whether this host can run a slot driver, with a fix for each finding",
  positionals: checkPositionals,
  run: async (ctx) => {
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
  },
});
