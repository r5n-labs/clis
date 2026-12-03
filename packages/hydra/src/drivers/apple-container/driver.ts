import { statfsSync } from "node:fs";
import { availableParallelism, freemem, homedir } from "node:os";
import { GUEST_RUN_DIR } from "../../images/guest";
import { isPublicIpv4 } from "../../net/ipv4";
import { isFleetSlotName } from "../argv";
import { DRIVERS } from "../catalogue";
import { TIMEOUTS_BEFORE_UNAVAILABLE } from "../tool-runner";
import type {
  Capacity,
  GoneProof,
  HostCheck,
  HostFinding,
  LogChunk,
  LogLimit,
  SlotDriver,
  SlotHandle,
  SlotSpec,
  SlotState,
} from "../types";
import {
  acceptArgs,
  createArgs,
  deleteArgs,
  logsArgs,
  POOL_LABEL,
  processNamesArgs,
  RUNNER_PROCESS,
  readyArgs,
  SECRET_BEARING_LABEL,
  startArgs,
  stopArgs,
  WORKER_PROCESS,
} from "./commands";
import { type ContainerEntry, readContainers, readVersions } from "./inventory";
import { FLEET_LABEL, type NetworkPool, type NetworkRange, networkPool } from "./networks";
import {
  APPLE_CONTAINER_TOOL,
  AppleContainerError,
  type AppleContainerLimits,
  type ContainerTool,
  containerTool,
  DEFAULT_LIMITS,
} from "./tool";

export type AppleContainerFleet = { dns?: readonly string[]; id: string; networks: NetworkRange };

export type AppleContainerOptions = {
  binary?: string;
  fleet?: AppleContainerFleet;
  limits?: Partial<AppleContainerLimits>;
};

export type AppleContainerDriver = SlotDriver & { networks(): NetworkPool };

export const APPLE_CONTAINER_VERSION = "1.7.1";
export const DEFAULT_GUEST_DNS: readonly string[] = ["1.1.1.1"];
export const EXIT_CODE_UNKNOWN = -1;

type Fleet = { dns: readonly string[]; id: string; pool: NetworkPool; prefix: string };

const DRIVER = "apple-container";
const FLEET_ID = /^[a-z0-9]+$/;
const DIGEST_REFERENCE = /^[A-Za-z0-9][^\s@]*@sha256:[0-9a-f]{64}$/;
const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const MS_PER_SECOND = 1000;
const CONSOLE_LOG = "console.log";
const CONTROL_CHARACTERS = /[^\P{Cc}\n\t]/gu;

export function appleContainerDriver(options: AppleContainerOptions = {}): AppleContainerDriver {
  const limits = { ...DEFAULT_LIMITS, ...options.limits };
  const tool = containerTool(options.binary ?? APPLE_CONTAINER_TOOL, limits);
  const fleet = options.fleet ? fleetOf(tool, options.fleet) : undefined;
  const started = new Set<string>();

  const needFleet = (operation: string): Fleet => {
    if (fleet) return fleet;
    throw new Error(`The apple-container driver needs a fleet to ${operation}`);
  };

  const own = (slot: SlotHandle, operation: string): Fleet => {
    const known = needFleet(operation);
    if (slot.driver !== DRIVER || !isFleetSlotName(slot.name, known.prefix)) {
      throw new AppleContainerError("invalid-name", operation, slot.name, `it is not a guest of fleet ${known.id}`);
    }
    return known;
  };

  const find = async (name: string): Promise<ContainerEntry | undefined> =>
    (await readContainers(tool)).find((container) => container.id === name);

  const waitFor = async (deadlineMs: number, operation: string, name: string, done: () => Promise<boolean>) => {
    const deadline = Date.now() + deadlineMs;
    while (!(await done())) {
      if (Date.now() >= deadline) {
        throw new AppleContainerError("not-ready", operation, name, `no answer within ${deadlineMs / MS_PER_SECOND} s`);
      }
      await Bun.sleep(limits.pollMs);
    }
  };

  const state = async (slot: SlotHandle): Promise<SlotState> => {
    own(slot, "read the state of a guest");
    const found = await find(slot.name);
    if (!found) return { kind: "gone" };
    if (found.state === "stopped") {
      return found.started || started.has(slot.name)
        ? { code: EXIT_CODE_UNKNOWN, kind: "exited" }
        : { kind: "preparing" };
    }
    if (found.state !== "running") return { kind: "running" };
    const probe = await tool.run("list the processes of", slot.name, processNamesArgs(slot.name), { check: false });
    const names = probe.exitCode === 0 ? probe.stdout.split("\n").map((line) => line.trim()) : [];
    return names.includes(RUNNER_PROCESS)
      ? { busy: names.includes(WORKER_PROCESS), kind: "runner-alive" }
      : { kind: "running" };
  };

  const remove = async (name: string): Promise<void> => {
    const found = await find(name);
    if (!found) return;
    if (found.state !== "stopped") {
      await tool.run("stop", name, stopArgs(name), { check: false, timeoutMs: limits.stopMs });
    }
    await tool.run("delete", name, deleteArgs(name));
  };

  const create = async (spec: SlotSpec): Promise<SlotHandle> => {
    const known = needFleet("create a guest");
    const slot: SlotHandle = { driver: DRIVER, name: spec.name, pool: spec.pool };
    own(slot, "create");
    if (spec.guestOs !== "linux") {
      throw new AppleContainerError("wrong-guest", "create", spec.name, "Apple container runs only Linux guests");
    }
    if (!DIGEST_REFERENCE.test(spec.image)) {
      throw new AppleContainerError(
        "refused-config",
        "create",
        spec.name,
        "the image must be pinned by its sha256 digest",
      );
    }
    if (tool.unavailable()) {
      throw new AppleContainerError(
        "unavailable",
        "create",
        spec.name,
        `${TIMEOUTS_BEFORE_UNAVAILABLE} container calls in a row timed out; a host check that finds the tool answering lifts this`,
      );
    }
    const network = await known.pool.take(spec.name);
    try {
      await tool.run("create", spec.name, createArgs({ dns: known.dns, fleet: known.id, network, spec }), {
        timeoutMs: limits.createMs,
      });
      const problems = configurationProblems(await find(spec.name), network);
      if (problems.length === 0) return slot;
      await remove(spec.name);
      throw new AppleContainerError("refused-config", "create", spec.name, problems.join("; "));
    } catch (error) {
      known.pool.release(spec.name);
      throw error;
    }
  };

  const start = async (slot: SlotHandle): Promise<void> => {
    own(slot, "start");
    await tool.run("start", slot.name, startArgs(slot.name));
    started.add(slot.name);
    await waitFor(limits.readyMs, "wait for the guest init of", slot.name, async () => {
      const ready = await tool.run("check the guest init of", slot.name, readyArgs(slot.name), { check: false });
      if (ready.exitCode === 0) return true;
      const found = await find(slot.name);
      if (found?.state === "running") return false;
      throw new AppleContainerError("not-ready", "start", slot.name, "the guest stopped before its init was ready");
    });
  };

  const runJit: SlotDriver["runJit"] = async (slot, jit) => {
    own(slot, "hand the runner configuration to");
    await tool.run("hand the runner configuration to", slot.name, acceptArgs(slot.name), { stdin: jit });
    await waitFor(limits.runnerMs, "wait for the runner of", slot.name, async () => {
      const current = await state(slot);
      if (current.kind === "runner-alive") return true;
      if (current.kind === "running") return false;
      throw new AppleContainerError("not-ready", "start the runner of", slot.name, "the guest stopped first");
    });
  };

  const destroy = async (slot: SlotHandle): Promise<void> => {
    const known = own(slot, "destroy");
    await remove(slot.name);
    known.pool.release(slot.name);
    started.delete(slot.name);
  };

  const verifyGone = async (slot: SlotHandle): Promise<GoneProof> => {
    own(slot, "verify the removal of");
    const containers = await readContainers(tool);
    const leftovers = containers
      .filter((container) => container.id === slot.name)
      .map((container) => `container ${container.id} (${container.state})`);
    return { checked: ["container"], leftovers };
  };

  const list = async (): Promise<readonly SlotHandle[]> => {
    const known = needFleet("list its guests");
    return (await readContainers(tool))
      .filter((container) => container.labels[FLEET_LABEL] === known.id && isFleetSlotName(container.id, known.prefix))
      .map((container) => ({ driver: DRIVER, name: container.id, pool: container.labels[POOL_LABEL] ?? "" }));
  };

  async function* logs(slot: SlotHandle, limit: LogLimit): AsyncIterable<LogChunk> {
    own(slot, "read the logs of");
    const found = await find(slot.name);
    if (found?.labels[SECRET_BEARING_LABEL] !== "false") return;
    const output = await tool.run("read the logs of", slot.name, logsArgs(slot.name), { maxOutputChars: limit.bytes });
    const text = output.stdout.replace(CONTROL_CHARACTERS, "");
    yield { file: CONSOLE_LOG, text: text.slice(Math.max(0, text.length - limit.bytes)) };
  }

  const checkHost = async (): Promise<HostCheck> => {
    const versions = await versionFindings(tool, APPLE_CONTAINER_VERSION);
    if (versions.answered) tool.recover();
    return { findings: versions.findings };
  };

  const health = async () => {
    const findings: HostFinding[] = [...(await versionFindings(tool, APPLE_CONTAINER_VERSION)).findings];
    if (tool.unavailable()) findings.push(unresponsiveFinding());
    if (fleet) findings.push(...(await poolFindings(fleet.pool)));
    return { findings };
  };

  const capacity = async (): Promise<Capacity> => {
    const known = needFleet("report its capacity");
    const disk = statfsSync(homedir());
    return {
      cpus: availableParallelism(),
      diskGiB: Math.floor((disk.bavail * disk.bsize) / GIB),
      guests: (await known.pool.status()).free.length,
      memoryMiB: Math.floor(freemem() / MIB),
    };
  };

  return {
    capabilities: () => DRIVERS[DRIVER].capabilities,
    capacity,
    checkHost,
    create,
    destroy,
    health,
    list,
    logs,
    networks: () => needFleet("manage its networks").pool,
    runJit,
    start,
    state,
    verifyGone,
  };
}

function fleetOf(tool: ContainerTool, fleet: AppleContainerFleet): Fleet {
  if (!FLEET_ID.test(fleet.id)) throw new Error(`Invalid fleet id "${fleet.id}"`);
  const dns = fleet.dns ?? DEFAULT_GUEST_DNS;
  if (dns.length === 0) throw new Error("A fleet needs at least one DNS server for its guests");
  for (const server of dns) {
    if (!isPublicIpv4(server)) {
      throw new Error(`The guest DNS server "${server}" must be a public IPv4 address`);
    }
  }
  return { dns, id: fleet.id, pool: networkPool(tool, fleet.id, fleet.networks), prefix: `hydra-${fleet.id}` };
}

function configurationProblems(container: ContainerEntry | undefined, network: string): string[] {
  if (!container) return ["the guest is missing after create"];
  const problems = [
    container.unread.length > 0 ? `its configuration does not show ${container.unread.join(", ")}` : "",
    container.mounts.some((mount) => !mount.tmpfs || mount.destination !== GUEST_RUN_DIR)
      ? "it mounts more than its RAM disk"
      : "",
    container.publishedPorts > 0 ? "it publishes ports" : "",
    container.publishedSockets > 0 ? "it publishes sockets" : "",
    container.ssh ? "it forwards the SSH agent" : "",
    container.virtualization ? "it has nested virtualisation" : "",
    container.networks.length === 1 && container.networks[0] === network ? "" : `it is not only on ${network}`,
  ];
  return problems.filter(Boolean);
}

async function versionFindings(
  tool: ContainerTool,
  pinned: string,
): Promise<{ answered: boolean; findings: HostFinding[] }> {
  let versions: Awaited<ReturnType<typeof readVersions>>;
  try {
    versions = await readVersions(tool);
  } catch (error) {
    return { answered: false, findings: [toolFinding(error, pinned)] };
  }
  const findings: HostFinding[] = [];
  if (versions.cli !== pinned) {
    findings.push({
      code: "tool-version",
      detail: `${tool.binary} is version ${versions.cli ?? "(unknown)"}; Hydra is pinned to ${pinned}`,
      fix: `Install Apple container ${pinned} from its signed release package`,
      level: "error",
    });
  }
  if (versions.services === undefined) {
    findings.push({
      code: "services",
      detail: "The container services do not answer for this user",
      fix: "Start them as this user with container system start",
      level: "error",
    });
  } else if (versions.services !== pinned) {
    findings.push({
      code: "services-version",
      detail: `The container services run version ${versions.services}; Hydra is pinned to ${pinned}`,
      fix: "Restart them with container system stop and container system start once no guest runs",
      level: "error",
    });
  }
  return { answered: true, findings };
}

async function poolFindings(pool: NetworkPool): Promise<readonly HostFinding[]> {
  try {
    return (await pool.status()).findings;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return [{ code: "network-pool", detail, fix: "Check that container network list answers", level: "error" }];
  }
}

function toolFinding(error: unknown, pinned: string): HostFinding {
  const reason = error instanceof AppleContainerError ? error.reason : "failed";
  const detail = error instanceof Error ? error.message : String(error);
  if (reason === "missing") {
    return {
      code: "tool-missing",
      detail,
      fix: `Install Apple container ${pinned} from its signed release package`,
      level: "error",
    };
  }
  if (reason === "timeout") {
    return {
      code: "tool-timeout",
      detail,
      fix: "Check that container system status answers; on macOS 27 container commands can hang while no process holds a pf enable reference",
      level: "error",
    };
  }
  return { code: "tool-failed", detail, fix: "Run container system version and fix what it reports", level: "error" };
}

function unresponsiveFinding(): HostFinding {
  return {
    code: "unresponsive",
    detail: `${TIMEOUTS_BEFORE_UNAVAILABLE} container calls in a row timed out, so Hydra starts no new guests on this driver`,
    fix: "Running guests keep their jobs; new guests start again once a host check finds the tool answering",
    level: "error",
  };
}
