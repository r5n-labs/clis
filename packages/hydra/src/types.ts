import type { AlertsConfig } from "./config/alerts";
import type { FleetConfig, PoolConfig } from "./config/pools";

export type Provider = "github" | "gitlab";

export type Os = "osx" | "linux" | "windows";

export type DnsHookConfig = { enabled: boolean; hosts: string[]; timeoutSeconds: number };

export type WorkspaceCleanupHookConfig = { enabled: boolean; keepToolCache: boolean };

export type JobHooksConfig = { dns: DnsHookConfig; workspaceCleanup: WorkspaceCleanupHookConfig };

export type JobHooksSettings = {
  [Hook in keyof JobHooksConfig]?: Partial<JobHooksConfig[Hook]>;
};

export type Profile = {
  directory: string;
  jobHooks?: JobHooksSettings;
  labels?: string;
  name: string;
  numberOfMachines: number;
  os: Os;
  overwrite: boolean;
  provider: Provider;
  run: boolean;
  runnerGroup?: string;
  url: string;
};

export type RunnerEntry = {
  agentId?: number;
  id: string;
  name: string;
  profile: string;
  provider: Provider;
  url: string;
  directory: string;
  createdAt: string;
};

export type CleanupTarget = "logs" | "work" | "shared";

export type CleanupConfig = {
  auto: boolean;
  intervalHours: number;
  olderThanDays: number;
  targets: CleanupTarget[];
  lastRun?: string;
};

export type AppCredentialsConfig = { appId: number; installationId: number; mode: "app"; privateKeyPath: string };

export type CredentialsConfig = AppCredentialsConfig | { mode: "gh" };

export type HydraConfig = {
  alerts?: AlertsConfig;
  cleanup?: Partial<CleanupConfig>;
  credentials?: CredentialsConfig;
  defaultProfile?: string;
  fleet?: FleetConfig;
  pools?: Record<string, PoolConfig>;
  profiles: Record<string, Profile>;
  runners?: RunnerEntry[];
};
