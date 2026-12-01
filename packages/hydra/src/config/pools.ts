import type { DockerSupport, DriverChoice, GuestOs, PoolNeeds } from "../drivers/types";

export const DEMAND_SOURCES = ["scaleset", "poll"] as const;

export type DemandSource = (typeof DEMAND_SOURCES)[number];

export const NO_CEILING = "none";

export type Ceiling = number | typeof NO_CEILING;

export type PoolResources = { cpus: number; diskGiB: number; memoryMiB: number };

export type FleetNetworks = { range: string; subnetPrefix: number };

export type FleetConfig = { dns?: string[]; id: string; networks?: FleetNetworks };

export type PoolConfig = {
  allowWeakerIsolation?: boolean;
  ceiling: Ceiling;
  demand: DemandSource;
  docker?: DockerSupport;
  driver: DriverChoice;
  foreignArch?: boolean;
  guestOs: GuestOs;
  guiSession?: boolean;
  labels: string[];
  maxJobMinutes?: number;
  priority?: number;
  resources: PoolResources;
  runnerGroup?: string;
  secretBearing?: boolean;
  url: string;
};

export function poolNeeds(config: PoolConfig): PoolNeeds {
  return {
    allowWeakerIsolation: config.allowWeakerIsolation ?? false,
    docker: config.docker ?? "none",
    foreignArch: config.foreignArch ?? false,
    guestOs: config.guestOs,
    guiSession: config.guiSession ?? false,
    secretBearing: config.secretBearing ?? false,
  };
}
