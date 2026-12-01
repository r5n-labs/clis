import {
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { boolean, enums, number, object, optional, string } from "banditypes";
import { runProcess } from "../process";
import type { GuestOs } from "../types";

export type SlotMeta = { guestOs: GuestOs; pid?: number; pool: string; rosetta: boolean; secretBearing: boolean };

export type StoreEntry = { guestOs: GuestOs | undefined; name: string };

export type SlotFiles = {
  dir: string;
  log(name: string): string;
  read(name: string): SlotMeta | undefined;
  remove(name: string): void;
  write(name: string, meta: SlotMeta): void;
};

const VMS_DIR = "vms";
const CONFIG_FILE = "config.json";
const PRIVATE_DIR = 0o700;
const PRIVATE_FILE = 0o600;
const PS_TIMEOUT_MS = 10_000;
const EXIT_POLL_MS = 250;
const KILL_WAIT_MS = 5000;
const TART_OS: Record<string, GuestOs> = { darwin: "macos", linux: "linux" };
const metaSchema = object({
  guestOs: enums(["linux", "macos"] as const),
  pid: number().or(optional()),
  pool: string(),
  rosetta: boolean(),
  secretBearing: boolean(),
});
const configSchema = object({ os: string() });

export function vmDirectory(store: string, name: string): string {
  return join(store, VMS_DIR, name);
}

export function readStore(store: string): StoreEntry[] {
  const directory = join(store, VMS_DIR);
  if (!existsSync(directory)) return [];
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ guestOs: guestOsOf(join(directory, entry.name, CONFIG_FILE)), name: entry.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function inStore(store: string, name: string): boolean {
  return existsSync(vmDirectory(store, name));
}

export function slotFiles(dir: string): SlotFiles {
  const ensure = () => mkdirSync(dir, { mode: PRIVATE_DIR, recursive: true });
  const path = (name: string, suffix: string) => join(dir, `${name}${suffix}`);
  return {
    dir,
    log: (name) => {
      ensure();
      return path(name, ".log");
    },
    read: (name) => {
      const file = path(name, ".json");
      if (!existsSync(file) || !lstatSync(file).isFile()) return undefined;
      try {
        return metaSchema(JSON.parse(readFileSync(file, "utf8"))) as SlotMeta;
      } catch {
        return undefined;
      }
    },
    remove: (name) => {
      rmSync(path(name, ".json"), { force: true });
      rmSync(path(name, ".log"), { force: true });
    },
    write: (name, meta) => {
      ensure();
      const file = path(name, ".json");
      const staged = `${file}.${process.pid}.tmp`;
      rmSync(staged, { force: true });
      const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;
      const descriptor = openSync(staged, flags, PRIVATE_FILE);
      try {
        fchmodSync(descriptor, PRIVATE_FILE);
        writeSync(descriptor, `${JSON.stringify(meta)}\n`);
      } finally {
        closeSync(descriptor);
      }
      renameSync(staged, file);
    },
  };
}

export async function runsVm(pid: number | undefined, name: string): Promise<boolean> {
  if (pid === undefined || !alive(pid)) return false;
  const result = await runProcess(["ps", "-ww", "-o", "args=", "-p", String(pid)], { timeoutMs: PS_TIMEOUT_MS });
  const args = result.stdout.trim().split(/\s+/);
  return result.exitCode === 0 && args.includes("run") && args.at(-1) === name;
}

export async function vmExited(pid: number | undefined, name: string, limitMs: number): Promise<boolean> {
  const deadline = Date.now() + limitMs;
  while (await runsVm(pid, name)) {
    if (Date.now() >= deadline) return false;
    await Bun.sleep(EXIT_POLL_MS);
  }
  return true;
}

export async function endVm(pid: number | undefined, name: string, graceMs: number): Promise<boolean> {
  if (pid === undefined || (await vmExited(pid, name, graceMs))) return true;
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
  return vmExited(pid, name, KILL_WAIT_MS);
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

function guestOsOf(path: string): GuestOs | undefined {
  try {
    const { os } = configSchema(JSON.parse(readFileSync(path, "utf8")));
    return Object.hasOwn(TART_OS, os) ? TART_OS[os] : undefined;
  } catch {
    return undefined;
  }
}
