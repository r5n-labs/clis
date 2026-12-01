import { statfs } from "node:fs/promises";
import type { DiskThresholds } from "./budget";

export type PressureLevel = "normal" | "warn" | "critical";

export type DiskState = "normal" | "warn" | "low" | "critical";

export type LiveReading = {
  cores: number;
  diskFreeGiB: number;
  freeMemoryMiB: number;
  load1: number;
  pressure: PressureLevel;
  readAt: number;
};

export type LiveSource = () => Promise<LiveReading>;

type ToolEnv = Record<string, string | undefined>;

export class LiveReadingError extends Error {
  readonly _tag = "LiveReadingError";

  constructor(
    readonly reading: string,
    detail: string,
    options?: ErrorOptions,
  ) {
    super(`Could not read ${reading}: ${detail}`, options);
    this.name = "LiveReadingError";
  }
}

const TOOL_TIMEOUT_MS = 10_000;
const BYTES_PER_MIB = 1024 * 1024;
const BYTES_PER_GIB = 1024 * BYTES_PER_MIB;
const SYSCTL_KEYS = ["kern.memorystatus_vm_pressure_level", "hw.logicalcpu", "vm.loadavg"];
const PRESSURE_LEVELS: Record<string, PressureLevel> = { "1": "normal", "2": "warn", "4": "critical" };
const PAGE_SIZE = /page size of (\d+) bytes/;
const FREE_PAGES = /^Pages free:\s+(\d+)\.?$/m;
const INACTIVE_PAGES = /^Pages inactive:\s+(\d+)\.?$/m;
const LOAD_AVERAGE = /^\{\s*([\d.]+)\s/;
const DECIMAL_RADIX = 10;

export type LiveSourceOptions = { env?: Record<string, string | undefined>; now?: () => number };

export function macosLiveSource(diskPath: string, options: LiveSourceOptions = {}): LiveSource {
  const now = options.now ?? Date.now;
  const env = options.env ?? process.env;
  return async () => {
    const [kernel, memory, diskFreeGiB] = await Promise.all([readSysctl(env), readVmStat(env), freeDiskGiB(diskPath)]);
    return { ...kernel, diskFreeGiB, freeMemoryMiB: memory, readAt: now() };
  };
}

export function diskState(freeGiB: number, thresholds: DiskThresholds): DiskState {
  if (freeGiB < thresholds.criticalGiB) return "critical";
  if (freeGiB < thresholds.lowGiB) return "low";
  return freeGiB < thresholds.warnGiB ? "warn" : "normal";
}

async function readSysctl(env: ToolEnv): Promise<Pick<LiveReading, "cores" | "load1" | "pressure">> {
  const output = await capture(["sysctl", "-n", ...SYSCTL_KEYS], env, "the kernel's memory pressure, CPUs and load");
  const [level, cores, load] = output.trim().split("\n");
  const coreCount = Number.parseInt(cores ?? "", DECIMAL_RADIX);
  const load1 = Number.parseFloat(LOAD_AVERAGE.exec(load ?? "")?.[1] ?? "");
  if (!Number.isSafeInteger(coreCount) || coreCount < 1 || !Number.isFinite(load1)) {
    throw new LiveReadingError("the kernel's CPUs and load", "sysctl printed an unexpected value");
  }
  return { cores: coreCount, load1, pressure: PRESSURE_LEVELS[level?.trim() ?? ""] ?? "critical" };
}

async function readVmStat(env: ToolEnv): Promise<number> {
  const output = await capture(["vm_stat"], env, "free and inactive memory");
  const pageSize = whole(PAGE_SIZE.exec(output)?.[1]);
  const free = whole(FREE_PAGES.exec(output)?.[1]);
  const inactive = whole(INACTIVE_PAGES.exec(output)?.[1]);
  if (pageSize === undefined || free === undefined || inactive === undefined) {
    throw new LiveReadingError("free and inactive memory", "vm_stat printed no page size, free or inactive count");
  }
  return Math.floor(((free + inactive) * pageSize) / BYTES_PER_MIB);
}

async function freeDiskGiB(path: string): Promise<number> {
  try {
    const stats = await statfs(path);
    return (stats.bavail * stats.bsize) / BYTES_PER_GIB;
  } catch (error) {
    throw new LiveReadingError(`free space on ${path}`, message(error), { cause: error });
  }
}

function whole(text: string | undefined): number | undefined {
  const value = Number.parseInt(text ?? "", DECIMAL_RADIX);
  return Number.isSafeInteger(value) ? value : undefined;
}

async function capture(argv: readonly string[], env: ToolEnv, reading: string): Promise<string> {
  try {
    const proc = Bun.spawn([...argv], {
      env,
      killSignal: "SIGKILL",
      stderr: "pipe",
      stdin: "ignore",
      stdout: "pipe",
      timeout: TOOL_TIMEOUT_MS,
    });
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (proc.signalCode !== null) throw new LiveReadingError(reading, `${argv[0]} was stopped by ${proc.signalCode}`);
    if (exitCode !== 0)
      throw new LiveReadingError(reading, `${argv[0]} exited with code ${exitCode}: ${stderr.trim()}`);
    return stdout;
  } catch (error) {
    if (error instanceof LiveReadingError) throw error;
    throw new LiveReadingError(reading, `${argv[0]} could not start (${message(error)})`, { cause: error });
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
