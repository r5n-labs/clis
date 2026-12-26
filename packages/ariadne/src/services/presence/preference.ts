import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  readBoolean,
  readEnum,
  readNonEmptyString,
  readNullableString,
  readObject,
  readRequired,
  ValidationError,
} from "../../domain/validate";
import { STORED_PRESENCE_METHODS, type StoredPresenceMethod } from "./types";

export type PresencePreference = {
  v: 1;
  method: StoredPresenceMethod;
  publicKey: string | null;
  requireVerified: boolean;
  setAt: string;
};
export type PreferenceRead =
  { status: "absent" } | { status: "valid"; preference: PresencePreference } | { status: "invalid"; reason: string };

export const PREFERENCE_VERSION = 1;

const USER_STATE = ".ari";
const PREFERENCE_FILE = "confirm.json";
const PREFERENCE_KEYS = ["v", "method", "publicKey", "requireVerified", "setAt"] as const;
const MISSING = "ENOENT";

export function userStateDirectory(): string {
  const home = process.env.HOME;
  return join(home === undefined || home === "" ? homedir() : home, USER_STATE);
}

export function presencePreferencePath(): string {
  return join(userStateDirectory(), PREFERENCE_FILE);
}

export function readPresencePreference(): PreferenceRead {
  const path = presencePreferencePath();
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if (isMissing(error)) return { status: "absent" };
    return { reason: `${path} cannot be read: ${String(error)}`, status: "invalid" };
  }
  try {
    return { preference: parsePreference(JSON.parse(text)), status: "valid" };
  } catch (error) {
    if (error instanceof ValidationError || error instanceof SyntaxError) {
      return { reason: `${path} is not a valid presence setting: ${error.message}`, status: "invalid" };
    }
    throw error;
  }
}

export function parsePreference(value: unknown): PresencePreference {
  const record = readObject(value, "confirm", PREFERENCE_KEYS);
  if (record.v !== PREFERENCE_VERSION) throw new ValidationError(`confirm.v must be ${PREFERENCE_VERSION}`);
  return {
    method: readRequired(record.method, "confirm.method", (item, path) =>
      readEnum(STORED_PRESENCE_METHODS, item, path),
    ),
    publicKey: readNullableString(record.publicKey ?? null, "confirm.publicKey"),
    requireVerified: readRequired(record.requireVerified, "confirm.requireVerified", readBoolean),
    setAt: readRequired(record.setAt, "confirm.setAt", readNonEmptyString),
    v: PREFERENCE_VERSION,
  };
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === MISSING;
}
