import { constants, existsSync } from "node:fs";
import { access } from "node:fs/promises";
import { attemptAsync } from "@r5n/cli-core";
import { HOST_OS_NAMES } from "./catalogue";
import type { Arch, HostOs } from "./types";

export type KvmAccess = "usable" | "denied" | "missing";

export type HostFacts = {
  arch: string;
  cgroupV2: boolean;
  kvm: KvmAccess;
  os: HostOs | undefined;
  osName: string;
  version: string | undefined;
};

const PROBE_TIMEOUT_MS = 10_000;
export const KVM_DEVICE = "/dev/kvm";
const CGROUP_V2_MARKER = "/sys/fs/cgroup/cgroup.controllers";
const UNKNOWN = "unknown";
const DECIMAL_RADIX = 10;
const KERNEL_OS: Record<string, HostOs> = { Darwin: "darwin", Linux: "linux" };
const MACHINE_ARCH: Record<string, Arch> = { aarch64: "arm64", amd64: "x86_64", arm64: "arm64", x86_64: "x86_64" };

export async function probeHost(): Promise<HostFacts> {
  const [kernel, machine] = await Promise.all([capture(["uname", "-s"]), capture(["uname", "-m"])]);
  const os = kernel && Object.hasOwn(KERNEL_OS, kernel) ? KERNEL_OS[kernel] : undefined;
  const version = await capture(os === "darwin" ? ["sw_vers", "-productVersion"] : ["uname", "-r"]);
  return {
    arch: (machine && Object.hasOwn(MACHINE_ARCH, machine) ? MACHINE_ARCH[machine] : machine) ?? UNKNOWN,
    cgroupV2: existsSync(CGROUP_V2_MARKER),
    kvm: await kvmAccess(),
    os,
    osName: os ? HOST_OS_NAMES[os] : (kernel ?? UNKNOWN),
    version,
  };
}

export function describeHost(facts: HostFacts): string {
  const parts = [`${facts.osName} ${facts.version ?? "(version unknown)"}`, facts.arch];
  if (facts.os === "linux") parts.push(`KVM ${facts.kvm}`, facts.cgroupV2 ? "cgroup v2" : "no cgroup v2");
  return parts.join(" · ");
}

export function majorVersion(version: string | undefined): number | undefined {
  const major = Number.parseInt(version ?? "", DECIMAL_RADIX);
  return Number.isSafeInteger(major) ? major : undefined;
}

async function kvmAccess(): Promise<KvmAccess> {
  try {
    await access(KVM_DEVICE, constants.R_OK | constants.W_OK);
    return "usable";
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "denied";
  }
}

async function capture(command: string[]): Promise<string | undefined> {
  return attemptAsync(async () => {
    const proc = Bun.spawn(command, { stderr: "ignore", stdin: "ignore", stdout: "pipe", timeout: PROBE_TIMEOUT_MS });
    const [output, exitCode] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    const value = output.trim();
    return exitCode === 0 && value ? value : undefined;
  });
}
