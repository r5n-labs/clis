import type { StdinSecret } from "./secret";
import type { DriverId, SlotDriver, SlotHandle } from "./types";

export type ArgvRefusalReason = "host-share" | "jit-config" | "suspend" | "virtualization";

export type DestroyRefusalReason = "foreign-driver" | "foreign-name" | "protected" | "unrecorded";

export type DestroyGuard = {
  fleetPrefix: string;
  protectedNames: readonly string[];
  recorded: (slot: SlotHandle) => boolean | Promise<boolean>;
};

const NO_FLAGS: readonly string[] = [];
const VIRTUALIZATION_FLAG = "--virtualization";
const LONG_FLAG_PREFIX = "--";
const SHORT_FLAG_PREFIX = "-";
const SHORT_FLAG_LENGTH = 2;
const NAME_PART = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const HOST_SHARE_FLAGS: Record<DriverId, readonly string[]> = {
  "apple-container": ["-v", "--volume", "--mount", "--ssh", "-p", "--publish", "--publish-socket"],
  firecracker: NO_FLAGS,
  native: NO_FLAGS,
  "podman-gvisor": ["-v", "--volume", "--mount", "--device", "-p", "--publish", "-P", "--publish-all"],
  tart: [
    "--dir",
    "--disk",
    "--net-softnet-expose",
    "--net-softnet-allow",
    "--net-bridged",
    "--net-host",
    "--vnc",
    "--vnc-experimental",
    "--serial-path",
  ],
};

const SUSPEND_FLAGS: Record<DriverId, readonly string[]> = {
  "apple-container": NO_FLAGS,
  firecracker: NO_FLAGS,
  native: NO_FLAGS,
  "podman-gvisor": NO_FLAGS,
  tart: ["--suspendable"],
};

const SUSPEND_COMMANDS: Record<DriverId, readonly string[]> = {
  "apple-container": NO_FLAGS,
  firecracker: NO_FLAGS,
  native: NO_FLAGS,
  "podman-gvisor": ["checkpoint"],
  tart: ["suspend"],
};

const VIRTUALIZATION_FLAGS: Record<DriverId, readonly string[]> = {
  "apple-container": [VIRTUALIZATION_FLAG],
  firecracker: [VIRTUALIZATION_FLAG],
  native: [VIRTUALIZATION_FLAG],
  "podman-gvisor": [VIRTUALIZATION_FLAG],
  tart: [VIRTUALIZATION_FLAG, "--nested"],
};

const ARGV_REASONS: Record<ArgvRefusalReason, string> = {
  "host-share": "it would share a host path, socket, port or network with the guest",
  "jit-config": "it holds the just-in-time runner configuration, which goes over stdin only",
  suspend: "it would write the guest's memory to disk",
  virtualization: "it would give the guest nested virtualisation",
};

const DESTROY_REASONS: Record<DestroyRefusalReason, string> = {
  "foreign-driver": "it belongs to another driver",
  "foreign-name": "its name lacks this fleet's prefix",
  protected: "its name is protected",
  unrecorded: "the ledger does not record it",
};

export class ArgvRefusedError extends Error {
  readonly _tag = "ArgvRefusedError";

  constructor(
    readonly driver: DriverId,
    readonly reason: ArgvRefusalReason,
    readonly index: number,
    readonly option: string | undefined,
  ) {
    super(`Refused argument ${index} of a ${driver} command${option ? ` (${option})` : ""}: ${ARGV_REASONS[reason]}`);
    this.name = "ArgvRefusedError";
  }
}

export class DestroyRefusedError extends Error {
  readonly _tag = "DestroyRefusedError";

  constructor(
    readonly slot: SlotHandle,
    readonly reason: DestroyRefusalReason,
  ) {
    super(`Refused to destroy ${slot.driver} slot ${slot.name} of pool ${slot.pool}: ${DESTROY_REASONS[reason]}`);
    this.name = "DestroyRefusedError";
  }
}

export function guardArgv(driver: DriverId, args: readonly string[], jit?: StdinSecret): readonly string[] {
  const rules: readonly [ArgvRefusalReason, readonly string[]][] = [
    ["host-share", HOST_SHARE_FLAGS[driver]],
    ["suspend", SUSPEND_FLAGS[driver]],
    ["virtualization", VIRTUALIZATION_FLAGS[driver]],
  ];
  for (const [index, token] of args.entries()) {
    if (jit?.contains(token)) throw new ArgvRefusedError(driver, "jit-config", index, undefined);
    if (SUSPEND_COMMANDS[driver].includes(token)) throw new ArgvRefusedError(driver, "suspend", index, token);
    for (const [reason, flags] of rules) {
      const flag = flags.find((candidate) => matchesFlag(token, candidate));
      if (flag) throw new ArgvRefusedError(driver, reason, index, flag);
    }
  }
  return args;
}

export function isFleetSlotName(name: string, fleetPrefix: string): boolean {
  if (!NAME_PART.test(fleetPrefix)) throw new Error(`Invalid fleet prefix "${fleetPrefix}"`);
  const rest = name.startsWith(`${fleetPrefix}-`) ? name.slice(fleetPrefix.length + 1) : "";
  return NAME_PART.test(rest);
}

export async function guardedDestroy(driver: SlotDriver, slot: SlotHandle, guard: DestroyGuard): Promise<void> {
  if (slot.driver !== driver.capabilities().id) throw new DestroyRefusedError(slot, "foreign-driver");
  if (!isFleetSlotName(slot.name, guard.fleetPrefix)) throw new DestroyRefusedError(slot, "foreign-name");
  if (guard.protectedNames.includes(slot.name)) throw new DestroyRefusedError(slot, "protected");
  if (!(await guard.recorded(slot))) throw new DestroyRefusedError(slot, "unrecorded");
  await driver.destroy(slot);
}

function matchesFlag(token: string, flag: string): boolean {
  if (token === flag || token.startsWith(`${flag}=`)) return true;
  if (flag.startsWith(LONG_FLAG_PREFIX) || flag.length !== SHORT_FLAG_LENGTH) return false;
  const isShortCluster = token.startsWith(SHORT_FLAG_PREFIX) && !token.startsWith(LONG_FLAG_PREFIX);
  return isShortCluster && token.slice(1).includes(flag.slice(1));
}
