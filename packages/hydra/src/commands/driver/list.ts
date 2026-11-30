import { color, log, validateKnownArgs } from "@r5n/cli-core";
import { BaseCommand, type Ctx } from "../../base-command";
import {
  AUTO_DRIVER,
  builtInDrivers,
  DRIVER_IDS,
  describeHost,
  GUEST_OS_NAMES,
  type GuestOs,
  type HostFacts,
  type PoolNeeds,
  platformFindings,
  probeHost,
  resolveDriver,
} from "../../drivers";
import { capabilityLine } from "./format";

const GUESTS: readonly GuestOs[] = ["linux", "macos"];
const PLAIN_NEEDS: Omit<PoolNeeds, "guestOs"> = {
  allowWeakerIsolation: false,
  docker: "none",
  foreignArch: false,
  guiSession: false,
  secretBearing: false,
};

export class DriverListCommand extends BaseCommand {
  name = "list";
  description = "List slot drivers, what each guarantees and whether this host can run it";

  async execute(ctx: Ctx) {
    validateKnownArgs(ctx.args, this.args, "Run 'hydra driver list --help' for supported options");
    const facts = await probeHost();
    const included = builtInDrivers();
    const lines = [`${color.bold("Host")} ${describeHost(facts)}`];

    for (const id of DRIVER_IDS) {
      const blocker = platformFindings(id, facts).find((finding) => finding.level === "error");
      const host = blocker ? `${color.red("✗")} ${blocker.detail}` : `${color.green("✓")} this host`;
      const build = included[id] ? "" : color.dim(" · not in this version");
      lines.push("", `${color.bold(id)}  ${host}${build}`, color.dim(`  ${capabilityLine(id)}`));
    }

    lines.push("", `${color.bold("auto")}  ${GUESTS.map((guest) => autoChoice(guest, facts)).join(" · ")}`);
    log.info(lines.join("\n"));
  }
}

function autoChoice(guestOs: GuestOs, facts: HostFacts): string {
  const resolution = resolveDriver(AUTO_DRIVER, { ...PLAIN_NEEDS, guestOs }, facts);
  return `${GUEST_OS_NAMES[guestOs]} guests: ${resolution.kind === "resolved" ? resolution.driver : color.dim("none")}`;
}
