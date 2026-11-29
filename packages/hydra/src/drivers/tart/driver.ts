import { existsSync, readFileSync, statfsSync } from "node:fs";
import { availableParallelism, freemem, homedir } from "node:os";
import { join } from "node:path";
import { parseGoldenName, variantFor } from "../../images/goldens";
import { RUNNER_PROCESS, WORKER_PROCESS } from "../apple-container/commands";
import { EXIT_CODE_UNKNOWN } from "../apple-container/driver";
import { isFleetSlotName } from "../argv";
import { BudgetUnavailableError } from "../budget";
import { DRIVERS, MACOS_GUESTS_PER_HOST } from "../catalogue";
import type {
  Capacity,
  GoneProof,
  HostCheck,
  HostFinding,
  LogChunk,
  LogLimit,
  SlotDriver,
  SlotHandle,
  SlotState,
} from "../types";
import {
  acceptArgs,
  cloneArgs,
  deleteArgs,
  logArgs,
  parseProbe,
  probeArgs,
  readyArgs,
  runArgs,
  setArgs,
  stopArgs,
} from "./commands";
import { softnetFindings, storeFindings, tartVersionFindings } from "./host";
import { softnetBlockList } from "./softnet";
import { inStore, readStore, runsVm, type SlotMeta, slotFiles, vmDirectory } from "./store";
import {
  DEFAULT_TART_LIMITS,
  TART_TIMEOUTS_BEFORE_UNAVAILABLE,
  TART_TOOL,
  TartError,
  type TartLimits,
  tartEnvironment,
  tartTool,
} from "./tool";

export type TartFleet = { id: string; stateDir: string };

export type TartOptions = {
  binary?: string;
  blocks?: readonly string[];
  checkImage?: (image: string, secretBearing: boolean) => Promise<void>;
  fleet?: TartFleet;
  limits?: Partial<TartLimits>;
  store?: string;
};

export type TartDriver = SlotDriver & { store: string };

type Fleet = { files: ReturnType<typeof slotFiles>; id: string; prefix: string };

const DRIVER = "tart";
const FLEET_ID = /^[a-z0-9]+$/;
const MIB = 1024 * 1024;
const GIB = 1024 * MIB;
const MS_PER_SECOND = 1000;
const STOPPED_WAIT_MS = 10_000;
const STOP_POLL_MS = 250;
const LOG_TAIL_CHARS = 2000;
const RUNNER_LOG = "Runner.log";
const CONTROL_CHARACTERS = /[^\P{Cc}\n\t]/gu;
const VM_LIMIT = /VZErrorDomain Code=6\b|virtualMachineLimitExceeded|number of virtual machines exceeds the limit/i;

export function defaultTartStore(): string {
  return process.env.TART_HOME || join(homedir(), ".tart");
}

export function tartDriver(options: TartOptions = {}): TartDriver {
  const limits = { ...DEFAULT_TART_LIMITS, ...options.limits };
  const store = options.store ?? defaultTartStore();
  const tool = tartTool(options.binary ?? TART_TOOL, limits, tartEnvironment(store));
  const fleet = options.fleet ? fleetOf(options.fleet) : undefined;
  const blocks = options.blocks ?? softnetBlockList();

  const needFleet = (operation: string): Fleet => {
    if (fleet) return fleet;
    throw new Error(`The tart driver needs a fleet to ${operation}`);
  };

  const own = (slot: SlotHandle, operation: string): Fleet => {
    const known = needFleet(operation);
    if (slot.driver !== DRIVER || !isFleetSlotName(slot.name, known.prefix)) {
      throw new TartError("invalid-name", operation, slot.name, `it is not a guest of fleet ${known.id}`);
    }
    return known;
  };

  const metaOf = (known: Fleet, name: string, operation: string): SlotMeta => {
    const meta = known.files.read(name);
    if (meta) return meta;
    throw new TartError("not-ready", operation, name, "Hydra holds no record of creating it");
  };

  const waitFor = async (deadlineMs: number, operation: string, name: string, done: () => Promise<boolean>) => {
    const deadline = Date.now() + deadlineMs;
    while (!(await done())) {
      if (Date.now() >= deadline) {
        throw new TartError("not-ready", operation, name, `no answer within ${deadlineMs / MS_PER_SECOND} s`);
      }
      await Bun.sleep(limits.pollMs);
    }
  };

  const runningMacosGuests = async (known: Fleet, except?: string): Promise<number> => {
    const guests = readStore(store).filter((entry) => entry.guestOs === "macos" && entry.name !== except);
    const running = await Promise.all(guests.map((entry) => runsVm(known.files.read(entry.name)?.pid, entry.name)));
    return running.filter(Boolean).length;
  };

  const create = async (spec: Parameters<SlotDriver["create"]>[0]): Promise<SlotHandle> => {
    const slot: SlotHandle = { driver: DRIVER, name: spec.name, pool: spec.pool };
    const known = own(slot, "create");
    const golden = parseGoldenName(spec.image);
    if (!golden || golden.guestOs !== spec.guestOs || golden.variant !== variantFor(spec.secretBearing)) {
      const wanted = `a ${spec.secretBearing ? "secret-bearing" : "general"} ${spec.guestOs} golden`;
      throw new TartError("refused-config", "create", spec.name, `${spec.image} is not ${wanted}`);
    }
    if (tool.unavailable()) {
      throw new TartError(
        "unavailable",
        "create",
        spec.name,
        `${TART_TIMEOUTS_BEFORE_UNAVAILABLE} tart calls in a row timed out; a host check that finds the tool answering lifts this`,
      );
    }
    if (!inStore(store, spec.image)) {
      throw new TartError("refused-config", "create", spec.name, `the golden ${spec.image} is not in the Tart store`);
    }
    await options.checkImage?.(spec.image, spec.secretBearing);
    await tool.run("clone", spec.name, cloneArgs(spec.image, spec.name), { timeoutMs: limits.cloneMs });
    try {
      await tool.run("size", spec.name, setArgs(spec.name, spec.cpus, spec.memoryMiB, spec.diskGiB));
      known.files.write(spec.name, {
        guestOs: spec.guestOs,
        pool: spec.pool,
        rosetta: spec.guestOs === "linux" && spec.foreignArch,
        secretBearing: spec.secretBearing,
      });
    } catch (error) {
      await tool.run("delete", spec.name, deleteArgs(spec.name), { check: false });
      known.files.remove(spec.name);
      throw error;
    }
    return slot;
  };

  const start = async (slot: SlotHandle): Promise<void> => {
    const known = own(slot, "start");
    const meta = metaOf(known, slot.name, "start");
    if (meta.guestOs === "macos" && (await runningMacosGuests(known, slot.name)) >= MACOS_GUESTS_PER_HOST) {
      throw new BudgetUnavailableError(
        "start",
        slot.name,
        `${MACOS_GUESTS_PER_HOST} macOS VMs already run on this host`,
      );
    }
    const logPath = known.files.log(slot.name);
    const pid = tool.launch(slot.name, runArgs({ blocks, name: slot.name, rosetta: meta.rosetta }), logPath);
    known.files.write(slot.name, { ...meta, pid });
    await waitFor(limits.readyMs, "wait for the guest of", slot.name, async () => {
      const ready = await tool.run("check the guest of", slot.name, readyArgs(slot.name), { check: false });
      if (ready.exitCode === 0) return true;
      if (await runsVm(pid, slot.name)) return false;
      const tail = readTail(logPath);
      if (VM_LIMIT.test(tail)) {
        throw new BudgetUnavailableError(
          "start",
          slot.name,
          "Virtualization.framework refused another VM on this host",
        );
      }
      throw new TartError(
        "not-ready",
        "start",
        slot.name,
        `the VM stopped before its guest was ready${tail ? `\n${tail}` : ""}`,
      );
    });
  };

  const state = async (slot: SlotHandle): Promise<SlotState> => {
    const known = own(slot, "read the state of a guest");
    if (!inStore(store, slot.name)) return { kind: "gone" };
    const meta = known.files.read(slot.name);
    if (meta?.pid === undefined) return { kind: "preparing" };
    if (!(await runsVm(meta.pid, slot.name))) return { code: EXIT_CODE_UNKNOWN, kind: "exited" };
    const probe = await tool.run("list the processes of", slot.name, probeArgs(slot.name), { check: false });
    if (probe.exitCode !== 0) return { kind: "running" };
    const { exitCode, processes } = parseProbe(probe.stdout);
    if (exitCode !== undefined) return { code: exitCode, kind: "exited" };
    return processes.includes(RUNNER_PROCESS)
      ? { busy: processes.includes(WORKER_PROCESS), kind: "runner-alive" }
      : { kind: "running" };
  };

  const runJit: SlotDriver["runJit"] = async (slot, jit) => {
    own(slot, "hand the runner configuration to");
    await tool.run("hand the runner configuration to", slot.name, acceptArgs(slot.name), { stdin: jit });
    await waitFor(limits.runnerMs, "wait for the runner of", slot.name, async () => {
      const current = await state(slot);
      if (current.kind === "runner-alive") return true;
      if (current.kind === "running") return false;
      throw new TartError("not-ready", "start the runner of", slot.name, "the runner or the VM stopped first");
    });
  };

  const destroy = async (slot: SlotHandle): Promise<void> => {
    const known = own(slot, "destroy");
    const pid = known.files.read(slot.name)?.pid;
    if (await runsVm(pid, slot.name)) {
      await tool.run("stop", slot.name, stopArgs(slot.name), { check: false, timeoutMs: limits.stopMs });
      await stopped(pid, slot.name);
    }
    if (inStore(store, slot.name)) await tool.run("delete", slot.name, deleteArgs(slot.name));
    known.files.remove(slot.name);
  };

  const verifyGone = async (slot: SlotHandle): Promise<GoneProof> => {
    const known = own(slot, "verify the removal of");
    const pid = known.files.read(slot.name)?.pid;
    const leftovers = [
      inStore(store, slot.name) ? `VM directory ${vmDirectory(store, slot.name)}` : "",
      (await runsVm(pid, slot.name)) ? `tart run process ${pid}` : "",
    ].filter(Boolean);
    return { checked: ["store", "process"], leftovers };
  };

  const list = async (): Promise<readonly SlotHandle[]> => {
    const known = needFleet("list its guests");
    return readStore(store)
      .filter((entry) => isFleetSlotName(entry.name, known.prefix))
      .map((entry) => ({ driver: DRIVER, name: entry.name, pool: known.files.read(entry.name)?.pool ?? "" }));
  };

  async function* logs(slot: SlotHandle, limit: LogLimit): AsyncIterable<LogChunk> {
    const known = own(slot, "read the logs of");
    const meta = known.files.read(slot.name);
    if (meta?.secretBearing !== false) return;
    const output = await tool.run("read the logs of", slot.name, logArgs(slot.name), { maxOutputChars: limit.bytes });
    const text = output.stdout.replace(CONTROL_CHARACTERS, "");
    if (text) yield { file: RUNNER_LOG, text: text.slice(Math.max(0, text.length - limit.bytes)) };
  }

  const hostFindings = async (): Promise<HostFinding[]> => {
    const versions = await tartVersionFindings(tool);
    if (versions.answered) tool.recover();
    return [...versions.findings, ...softnetFindings(tool.env.PATH), ...storeFindings(store)];
  };

  const checkHost = async (): Promise<HostCheck> => ({ findings: await hostFindings() });

  const health = async () => {
    const findings = await hostFindings();
    if (tool.unavailable()) findings.push(unresponsiveFinding());
    return { findings };
  };

  const capacity = async (): Promise<Capacity> => {
    const known = needFleet("report its capacity");
    const disk = statfsSync(existsSync(store) ? store : homedir());
    return {
      cpus: availableParallelism(),
      diskGiB: Math.floor((disk.bavail * disk.bsize) / GIB),
      guests: Math.max(0, MACOS_GUESTS_PER_HOST - (await runningMacosGuests(known))),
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
    runJit,
    start,
    state,
    store,
    verifyGone,
  };
}

function fleetOf(fleet: TartFleet): Fleet {
  if (!FLEET_ID.test(fleet.id)) throw new Error(`Invalid fleet id "${fleet.id}"`);
  return { files: slotFiles(fleet.stateDir), id: fleet.id, prefix: `hydra-${fleet.id}` };
}

async function stopped(pid: number | undefined, name: string): Promise<void> {
  const deadline = Date.now() + STOPPED_WAIT_MS;
  while (await runsVm(pid, name)) {
    if (Date.now() >= deadline) {
      process.kill(pid as number, "SIGKILL");
      return;
    }
    await Bun.sleep(STOP_POLL_MS);
  }
}

function readTail(path: string): string {
  try {
    const text = readFileSync(path, "utf8").replace(CONTROL_CHARACTERS, "").trim();
    return text.slice(Math.max(0, text.length - LOG_TAIL_CHARS));
  } catch {
    return "";
  }
}

function unresponsiveFinding(): HostFinding {
  return {
    code: "unresponsive",
    detail: `${TART_TIMEOUTS_BEFORE_UNAVAILABLE} tart calls in a row timed out, so Hydra starts no new guests on this driver`,
    fix: "Running guests keep their jobs; new guests start again once a host check finds the tool answering",
    level: "error",
  };
}
