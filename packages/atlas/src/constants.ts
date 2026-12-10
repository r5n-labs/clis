import type { AtlasConfig } from "./types";

export const CLI_NAME = "ATLAS";
export const CLI_BIN = "atlas";
export const CLI_DESCRIPTION = "Profile-based env composition for apps and environments";
export const ATLAS_DIR = ".atlas";
export const ATLAS_CONFIG_FILE = "config.json";
export const DEFAULT_EXPORT_FILE = ".env";
export const TRUSTED_DIRS_ENV = "ATLAS_TRUSTED_DIRS";
export const TRUST_ALL_DIRECTORIES = "*";

export const DEFAULT_ATLAS_CONFIG: AtlasConfig = {
  defaults: { profiles: [], exportFile: DEFAULT_EXPORT_FILE },
  profiles: {},
};

export const UNKNOWN_PROFILE_TAG = "AtlasUnknownProfile";
export const PROFILE_CYCLE_TAG = "AtlasProfileCycle";
export const INVALID_CONFIG_TAG = "AtlasInvalidConfig";
export const OUTPUT_NOT_FILE_TAG = "AtlasOutputNotFile";
export const OUTPUT_EXISTS_TAG = "AtlasOutputExists";
export const WRITE_FAILED_TAG = "AtlasWriteFailed";
export const NOTHING_TO_EXPORT_TAG = "AtlasNothingToExport";
