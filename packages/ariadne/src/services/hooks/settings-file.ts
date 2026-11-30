import { randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { Exit, updateJson } from "@r5n/cli-core";

export type InstallAction = "created" | "updated" | "unchanged";

export type JsonObject = Record<string, unknown>;

const JSON_INDENT = 2;

export function readJsonObject(root: string, file: string): JsonObject | null {
  const path = join(root, file);
  if (!existsSync(path)) return null;
  const text = readFileSync(path, "utf8");
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Exit(`${file} is not valid JSON (${reason})`, `Fix ${file}, then run the command again`);
  }
  if (isJsonObject(value)) return value;
  throw new Exit(`${file} does not hold a JSON object`, `Fix ${file}, then run the command again`);
}

export function writeJsonObject(root: string, file: string, value: JsonObject): InstallAction {
  const path = join(root, file);
  if (!existsSync(path)) {
    writeAtomically(path, `${JSON.stringify(value, null, JSON_INDENT)}\n`, undefined);
    return "created";
  }
  const text = readFileSync(path, "utf8");
  const next = updateJson(text, value);
  if (next === text) return "unchanged";
  writeAtomically(path, next, statSync(path).mode);
  return "updated";
}

export function writeAtomically(path: string, text: string, mode: number | undefined): void {
  const target = linkTarget(path);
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

export function existingMode(path: string): number | undefined {
  return existsSync(path) ? statSync(path).mode : undefined;
}

function linkTarget(path: string): string {
  if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() !== true) return path;
  return existsSync(path) ? realpathSync(path) : resolve(dirname(path), readlinkSync(path));
}

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
