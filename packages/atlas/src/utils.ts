import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { UsageError } from "@r5n/cli-core";

export function validatePathOption(value: string | undefined, flag: string, hint: string): void {
  if (value !== undefined && value.trim().length === 0) {
    throw new UsageError(`--${flag} must not be empty`, hint);
  }
}

export function resolveWorkingDirectory(value: string | undefined, usage: string): string {
  validatePathOption(value, "cwd", usage);
  const path = value === undefined ? process.cwd() : resolvePath(value);
  if (!isDirectory(path)) {
    throw new UsageError(`Working directory is not a directory: ${path}`, usage);
  }
  return path;
}

export function hasErrorCode(error: unknown, code: string): boolean {
  return errorCode(error) === code;
}

export function errorCode(error: unknown): string | undefined {
  if (!(error instanceof Error) || !("code" in error)) return undefined;
  return typeof error.code === "string" ? error.code : undefined;
}

export function homeDirectory(): string {
  return process.env.HOME || homedir();
}

export function resolvePath(path: string, baseDir = process.cwd()): string {
  if (path === "~") return homeDirectory();
  if (path.startsWith("~/")) return resolve(homeDirectory(), path.slice(2));
  if (isAbsolute(path)) return path;
  return resolve(baseDir, path);
}

export function canonicalPath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export function parseProfileOption(value: string | undefined, usage: string): string[] | undefined {
  if (value === undefined) return undefined;

  const profiles = splitCsv(value);
  if (profiles.length === 0) {
    throw new UsageError("--profile must include at least one profile", usage);
  }

  return profiles;
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
  } catch {
    return false;
  }
}

function splitCsv(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}
