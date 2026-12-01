import { color, log } from "@r5n/cli-core";
import { defineCommand } from "../../define-command";
import {
  AUTO_DRIVER,
  builtInDrivers,
  DRIVER_IDS,
  DRIVERS,
  type DriverCapabilities,
  type DriverId,
  type DriverSet,
  describeHost,
  GUEST_OS_NAMES,
  type GuestOs,
  type HostFacts,
  type HostFinding,
  type PoolNeeds,
  platformFindings,
  probeHost,
  resolveDriver,
} from "../../drivers";
import { capabilityLine } from "./format";

export type ListedDriver = {
  blocker?: HostFinding;
  capabilities: Omit<DriverCapabilities, "id">;
  fitsHost: boolean;
  id: DriverId;
  included: boolean;
};

export type DriverListing = { auto: Record<GuestOs, DriverId | null>; drivers: ListedDriver[]; host: HostFacts };

const GUESTS: readonly GuestOs[] = ["linux", "macos"];
const PLAIN_NEEDS: Omit<PoolNeeds, "guestOs"> = {
  allowWeakerIsolation: false,
  docker: "none",
  foreignArch: false,
  guiSession: false,
  secretBearing: false,
};

export const driverList = defineCommand({
  name: "list",
  description: "List slot drivers, what each guarantees and whether this host can run it",
  json: true,
  examples: ["hydra driver list", "hydra driver list --json"],
  run: async (ctx) => {
    const listing = listDrivers(await probeHost(), builtInDrivers());
    if (!ctx.json) log.info(listingText(listing));
    ctx.output.result(listing);
  },
});

function listDrivers(facts: HostFacts, included: DriverSet): DriverListing {
  return {
    auto: { linux: autoChoice("linux", facts), macos: autoChoice("macos", facts) },
    drivers: DRIVER_IDS.map((id) => listedDriver(id, facts, included)),
    host: facts,
  };
}

function listedDriver(id: DriverId, facts: HostFacts, included: DriverSet): ListedDriver {
  const { id: _id, ...capabilities } = DRIVERS[id].capabilities;
  const blocker = platformFindings(id, facts).find((finding) => finding.level === "error");
  return {
    ...(blocker ? { blocker } : {}),
    capabilities,
    fitsHost: !blocker,
    id,
    included: included[id] !== undefined,
  };
}

function autoChoice(guestOs: GuestOs, facts: HostFacts): DriverId | null {
  const resolution = resolveDriver(AUTO_DRIVER, { ...PLAIN_NEEDS, guestOs }, facts);
  return resolution.kind === "resolved" ? resolution.driver : null;
}

function listingText(listing: DriverListing): string {
  const lines = [`${color.bold("Host")} ${describeHost(listing.host)}`];
  for (const driver of listing.drivers) {
    const host = driver.blocker ? `${color.red("✗")} ${driver.blocker.detail}` : `${color.green("✓")} this host`;
    const build = driver.included ? "" : color.dim(" · not in this version");
    lines.push("", `${color.bold(driver.id)}  ${host}${build}`, color.dim(`  ${capabilityLine(driver.id)}`));
  }
  const auto = GUESTS.map(
    (guestOs) => `${GUEST_OS_NAMES[guestOs]} guests: ${listing.auto[guestOs] ?? color.dim("none")}`,
  );
  lines.push("", `${color.bold("auto")}  ${auto.join(" · ")}`);
  return lines.join("\n");
}
