import type { AtlasConfig } from "./types";

export const CLI_NAME = "ATLAS";
export const CLI_BIN = "atlas";
export const CLI_DESCRIPTION = "Profile-based env composition for apps and environments";
export const ATLAS_DIR = ".atlas";
export const ATLAS_CONFIG_FILE = "config.json";
export const CLI_STATE_FILE = "cli-state.json";
export const DEFAULT_EXPORT_FILE = ".env";
export const TRUSTED_DIRS_ENV = "ATLAS_TRUSTED_DIRS";
export const TRUST_ALL_DIRECTORIES = "*";

export const DEFAULT_ATLAS_CONFIG: AtlasConfig = {
  defaults: { profiles: [], exportFile: DEFAULT_EXPORT_FILE },
  profiles: {},
};
