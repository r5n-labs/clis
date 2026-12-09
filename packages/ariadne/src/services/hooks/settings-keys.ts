import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { record, unknown } from "banditypes";
import { type InstallAction, type JsonObject, readState, writeAtomically } from "./settings-file";

export type KeyAction = Exclude<InstallAction, "removed"> | "skipped";
export type KeyChange = { key: string; action: KeyAction };

type KeyReceipts = Record<string, Record<string, unknown>>;

export const AUTO_MEMORY_KEY = "autoMemoryEnabled";
export const SETTINGS_KEYS_STORE = "settings-keys.json";

const PRIVATE_MODE = 0o600;
const receiptsSchema = record(record(unknown()));

export function plannedKeys(defaults: JsonObject, before: string | null, settings: JsonObject): KeyChange[] {
  return Object.entries(defaults).map(([key, value]) => ({ action: keyAction(before, settings, key, value), key }));
}

export function missingKeys(defaults: JsonObject, settings: JsonObject): JsonObject {
  return Object.fromEntries(Object.entries(defaults).filter(([key]) => !Object.hasOwn(settings, key)));
}

export function recordedKeys(state: string, file: string): JsonObject {
  return readReceipts(state)[file] ?? {};
}

export function recordKeys(state: string, file: string, keys: JsonObject): void {
  if (Object.keys(keys).length === 0) return;
  const receipts = readReceipts(state);
  writeReceipts(state, { ...receipts, [file]: { ...(receipts[file] ?? {}), ...keys } });
}

export function forgetKeys(state: string, file: string): void {
  const { [file]: previous, ...others } = readReceipts(state);
  if (previous === undefined) return;
  writeReceipts(state, others);
}

export function withoutRecordedKeys(settings: JsonObject, recorded: JsonObject): JsonObject {
  return Object.fromEntries(
    Object.entries(settings).filter(
      ([key, value]) => !(Object.hasOwn(recorded, key) && isDeepStrictEqual(recorded[key], value)),
    ),
  );
}

function keyAction(before: string | null, settings: JsonObject, key: string, value: unknown): KeyAction {
  if (!Object.hasOwn(settings, key)) return before === null ? "created" : "updated";
  return isDeepStrictEqual(settings[key], value) ? "unchanged" : "skipped";
}

function readReceipts(state: string): KeyReceipts {
  return readState(join(state, SETTINGS_KEYS_STORE), receiptsSchema, {});
}

function writeReceipts(state: string, receipts: KeyReceipts): void {
  writeAtomically(join(state, SETTINGS_KEYS_STORE), `${JSON.stringify(receipts)}\n`, PRIVATE_MODE);
}
