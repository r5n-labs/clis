import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { type UserEnvironment, userState } from "../integrations/user-paths";
import { RUN_VARIABLE } from "../run-marker";

export type NotifySetting = "on" | "off";

export const CHECK_VARIABLE = "ARI_UPDATE_CHECK";
export const STATE_FILE = "cli-state.json";
export const NOTIFY_KEY = "updates";

const CHECK_OFF = "0";
const NOTIFIER_VARIABLE = "NO_UPDATE_NOTIFIER";
const CI_VARIABLE = "CI";
const CI_OFF: ReadonlySet<string> = new Set(["", "0", "false"]);
const MAX_STATE_BYTES = 64 * 1024;

export function networkOff(env: UserEnvironment): string | null {
  return env[CHECK_VARIABLE] === CHECK_OFF ? `${CHECK_VARIABLE}=0 turns the update check off` : null;
}

export function checkOff(env: UserEnvironment): string | null {
  const network = networkOff(env);
  if (network !== null) return network;
  if ((env[NOTIFIER_VARIABLE] ?? "").length > 0) return `${NOTIFIER_VARIABLE} is set`;
  if (!CI_OFF.has((env[CI_VARIABLE] ?? "").trim().toLowerCase())) return `${CI_VARIABLE} is set`;
  if ((env[RUN_VARIABLE] ?? "").length > 0) return "an unattended run checks for no updates";
  return notifySetting(env) === "off" ? "'ari update --notify off' turned the notices off" : null;
}

export function notifySetting(env: UserEnvironment): NotifySetting {
  const path = join(userState(env), STATE_FILE);
  try {
    if (!existsSync(path) || statSync(path).size > MAX_STATE_BYTES) return "on";
    const state: unknown = JSON.parse(readFileSync(path, "utf8"));
    const value = typeof state === "object" && state !== null ? (state as Record<string, unknown>)[NOTIFY_KEY] : null;
    return value === "off" ? "off" : "on";
  } catch {
    return "on";
  }
}
