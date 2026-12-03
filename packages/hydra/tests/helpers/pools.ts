import type { PoolConfig } from "../../src/config/pools";
import type { SlotSpec } from "../../src/drivers/types";
import type { Json } from "./host";

export const LINUX_LABELS = ["self-hosted", "Linux", "ARM64", "acme-linux"];
export const SERVE_TIMING = {
  healthMs: 50,
  pollMs: 10,
  retryMs: 20,
  stopMs: 1_000,
  tickMs: 20,
  undestroyedRetryMs: 50,
};

const LINUX_RESOURCES = { cpus: 2, diskGiB: 30, memoryMiB: 4096 };

export function linuxPoolConfig(runnerGroup: string): PoolConfig {
  return {
    ceiling: "none",
    demand: "scaleset",
    driver: "apple-container",
    guestOs: "linux",
    labels: [...LINUX_LABELS],
    resources: { ...LINUX_RESOURCES },
    runnerGroup,
    url: "https://github.com/acme",
  };
}

export function linuxSlotSpecs(image = ""): (pool: string, name: string) => SlotSpec {
  return (pool, name) => ({
    ...LINUX_RESOURCES,
    docker: false,
    foreignArch: false,
    guestOs: "linux",
    image,
    name,
    pool,
    secretBearing: false,
  });
}

export function linuxPool(overrides: Json = {}): Json {
  return {
    ceiling: "none",
    demand: "scaleset",
    driver: "apple-container",
    guestOs: "linux",
    labels: [...LINUX_LABELS],
    resources: { cpus: 2, diskGiB: 30, memoryMiB: 3072 },
    runnerGroup: "ci",
    url: "https://github.com/acme",
    ...overrides,
  };
}
