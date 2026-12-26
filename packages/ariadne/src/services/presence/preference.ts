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
import { type HomeFileRead, readHomeFile, userStateDirectory } from "./home-file";
import { STORED_PRESENCE_METHODS, type StoredPresenceMethod } from "./types";

export type PresencePreference = {
  v: 1;
  method: StoredPresenceMethod;
  publicKey: string | null;
  requireVerified: boolean;
  setAt: string;
};

export const PREFERENCE_VERSION = 1;

const PREFERENCE_FILE = "confirm.json";
const PREFERENCE_KEYS = ["v", "method", "publicKey", "requireVerified", "setAt"] as const;
const PREFERENCE_NAME = "presence setting";

export function presencePreferencePath(): string {
  return join(userStateDirectory(), PREFERENCE_FILE);
}

export function readPresencePreference(): HomeFileRead<PresencePreference> {
  return readHomeFile(presencePreferencePath(), PREFERENCE_NAME, parsePreference);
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
