import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { editJson, withoutComments } from "./json-edit";
import { canonicalPath } from "./projects";

export type InstallAction = "created" | "updated" | "unchanged" | "removed";

export type JsonObject = Record<string, unknown>;

const JSON_INDENT = 2;

export function readJsonObject(root: string, file: string): JsonObject | null {
  const text = settingsText(root, file);
  return text === null ? null : parseJsonObject(file, text);
}

export function settingsText(root: string, file: string): string | null {
  const path = join(root, file);
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

export function parseJsonObject(file: string, text: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(withoutComments(text));
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`${file} is not valid JSON (${reason})`, `Fix ${file}, then run the command again`);
  }
  if (isJsonObject(value)) return value;
  throw new Exit(`${file} does not hold a JSON object`, `Fix ${file}, then run the command again`);
}

export function readState<T>(path: string, read: (value: unknown) => T, fallback: T): T {
  if (!existsSync(path)) return fallback;
  try {
    return read(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return fallback;
  }
}

export function writeJsonObject(root: string, file: string, value: JsonObject): InstallAction {
  return writeSettings(root, file, jsonObjectText(settingsText(root, file), value));
}

export function jsonObjectText(text: string | null, value: JsonObject): string {
  return text === null ? `${JSON.stringify(value, null, JSON_INDENT)}\n` : editJson(text, value);
}

export function writeSettings(root: string, file: string, next: string): InstallAction {
  const path = join(root, file);
  const text = settingsText(root, file);
  const action = plannedAction(text, next);
  if (action !== "unchanged") writeAtomically(path, next, existingMode(path));
  return action;
}

export function plannedAction(before: string | null, next: string): InstallAction {
  if (before === next) return "unchanged";
  return before === null ? "created" : "updated";
}

export function writeAtomically(path: string, text: string, mode?: number): void {
  const target = canonicalPath(path);
  mkdirSync(dirname(target), { recursive: true });
  const temporary = join(dirname(target), `.${basename(target)}.${process.pid}.${randomUUID()}.tmp`);
  try {
    writeFileSync(temporary, text);
    if (mode !== undefined) chmodSync(temporary, mode);
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
}

function existingMode(path: string): number | undefined {
  return existsSync(path) ? statSync(path).mode : undefined;
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
