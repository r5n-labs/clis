import type { UserEnvironment } from "../integrations/user-paths";

export type RegistryLocation = { kind: "ok"; url: string } | { kind: "failed"; reason: string };

export const DEFAULT_REGISTRY = "https://registry.npmjs.org/";
export const REGISTRY_VARIABLE = "ARI_UPDATE_REGISTRY";
export const NPM_REGISTRY_VARIABLE = "npm_config_registry";

const PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);

export function registryLocation(env: UserEnvironment): RegistryLocation {
  const configured = [env[REGISTRY_VARIABLE], env[NPM_REGISTRY_VARIABLE]].find(
    (value): value is string => value !== undefined && value.trim().length > 0,
  );
  const text = configured?.trim() ?? DEFAULT_REGISTRY;
  const parsed = URL.canParse(text) ? new URL(text) : null;
  if (parsed === null || !PROTOCOLS.has(parsed.protocol)) {
    return { kind: "failed", reason: "the configured registry is not an http or https URL" };
  }
  parsed.username = "";
  parsed.password = "";
  parsed.search = "";
  parsed.hash = "";
  const base = parsed.href.endsWith("/") ? parsed.href : `${parsed.href}/`;
  return { kind: "ok", url: base };
}
