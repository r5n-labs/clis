import { readFileSync, readlinkSync } from "node:fs";
import { sha256Hex } from "../domain/hash";
import { SUCCESS } from "./repo";

type RawSpace = { boot: string; namespace: string };

export const PROCESS_SPACE_PREFIX = "ari-run-lock\n";

const SEPARATOR = "\n";
const LINUX_BOOT_ID = "/proc/sys/kernel/random/boot_id";
const LINUX_PID_NAMESPACE = "/proc/self/ns/pid";
const DARWIN_SYSCTL = "/usr/sbin/sysctl";
const DARWIN_BOOT_SESSION = "kern.bootsessionuuid";
const NO_NAMESPACE = "";

const cache: { computed: boolean; value: string | null } = { computed: false, value: null };

export function processSpace(): string | null {
  if (!cache.computed) {
    cache.value = hashed(rawSpace());
    cache.computed = true;
  }
  return cache.value;
}

function hashed(raw: RawSpace | null): string | null {
  if (raw === null || raw.boot.length === 0) return null;
  return sha256Hex(`${PROCESS_SPACE_PREFIX}${raw.boot}${SEPARATOR}${raw.namespace}`);
}

function rawSpace(): RawSpace | null {
  switch (process.platform) {
    case "linux":
      return linuxSpace();
    case "darwin":
      return darwinSpace();
    default:
      return null;
  }
}

function linuxSpace(): RawSpace | null {
  try {
    const namespace = readlinkSync(LINUX_PID_NAMESPACE);
    return namespace.length === 0 ? null : { boot: readFileSync(LINUX_BOOT_ID, "utf8").trim(), namespace };
  } catch {
    return null;
  }
}

function darwinSpace(): RawSpace | null {
  try {
    const result = Bun.spawnSync([DARWIN_SYSCTL, "-n", DARWIN_BOOT_SESSION], {
      env: { ...process.env, LC_ALL: "C" },
      stderr: "ignore",
      stdin: "ignore",
      stdout: "pipe",
    });
    if (result.exitCode !== SUCCESS) return null;
    return { boot: result.stdout.toString().trim(), namespace: NO_NAMESPACE };
  } catch {
    return null;
  }
}
