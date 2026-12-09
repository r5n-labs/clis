import type { CleanupTarget, HydraConfig } from "./types";

export const CLI_BIN = "hydra";

export const DEFAULT_PROFILE = "default";

export const INIT_PROFILE = "main";

export const NO_RUNNERS_HINT = "Run hydra start --create to provision runners";

export const RESERVED_PROFILE_NAMES: readonly string[] = ["list", "remove", "default"];

export const DEFAULT_CONFIG: HydraConfig = { profiles: {} };

export const DEFAULT_CLEANUP_AUTO = false;
export const DEFAULT_CLEANUP_INTERVAL_HOURS = 24;
export const DEFAULT_CLEANUP_OLDER_THAN_DAYS = 7;
export const DEFAULT_CLEANUP_TARGETS: CleanupTarget[] = ["logs", "shared"];

export const DEFAULT_WORKSPACE_CLEANUP_ENABLED = false;
export const NEW_PROFILE_WORKSPACE_CLEANUP_ENABLED = true;
export const DEFAULT_WORKSPACE_CLEANUP_KEEP_TOOL_CACHE = true;

export const DEFAULT_DNS_HOOK_ENABLED = true;
export const DEFAULT_DNS_HOOK_TIMEOUT_SECONDS = 120;
export const DEFAULT_DNS_HOOK_HOSTS: readonly string[] = [
  "github.com",
  "api.github.com",
  "objects.githubusercontent.com",
  "pipelines.actions.githubusercontent.com",
];
