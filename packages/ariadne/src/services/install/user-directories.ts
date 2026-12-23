import { existsSync, readdirSync, rmdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { array, string } from "banditypes";
import { canonicalPath } from "../hooks/projects";
import { isJsonObject, readState, writeAtomically } from "../hooks/settings-file";
import { USER_RECEIPTS_STORE } from "../hooks/user-hooks";
import { type UserEnvironment, userHome, userReceipts, userState } from "../integrations/user-paths";
import { USER_SKILLS_STORE } from "./user-skill";

const DIRECTORIES_FILE = "user-directories.json";
const PRIVATE_MODE = 0o600;
const directoriesSchema = array(string());

export function missingDirectories(files: readonly string[], env: UserEnvironment = process.env): string[] {
  const home = canonicalPath(userHome(env));
  const missing = new Set<string>();
  for (const file of files) {
    let directory = dirname(file);
    while (directory !== home && dirname(directory) !== directory && !existsSync(directory)) {
      missing.add(directory);
      directory = dirname(directory);
    }
  }
  for (const directory of [userState(env), userReceipts(env)]) {
    if (!existsSync(directory)) missing.add(directory);
  }
  return [...missing].sort();
}

export function recordCreatedDirectories(directories: readonly string[], env: UserEnvironment = process.env): void {
  if (directories.length === 0) return;
  const recorded = createdDirectories(env);
  const merged = [...new Set([...recorded, ...directories])].sort();
  if (merged.length === recorded.length) return;
  writeAtomically(directoriesPath(env), `${JSON.stringify(merged)}\n`, PRIVATE_MODE);
}

export function takeCreatedDirectories(env: UserEnvironment = process.env): string[] {
  const directories = createdDirectories(env);
  rmSync(directoriesPath(env), { force: true });
  for (const store of [USER_RECEIPTS_STORE, USER_SKILLS_STORE]) {
    const path = join(userReceipts(env), store);
    if (readState(path, (value) => isJsonObject(value) && Object.keys(value).length === 0, false)) {
      rmSync(path, { force: true });
    }
  }
  return directories;
}

export function removeEmptyCreated(directories: readonly string[]): void {
  const deepestFirst = [...directories].sort((left, right) => right.length - left.length);
  for (const directory of deepestFirst) removeIfEmpty(directory);
}

function removeIfEmpty(directory: string): void {
  try {
    if (statSync(directory).isDirectory() && readdirSync(directory).length === 0) rmdirSync(directory);
  } catch {
    return;
  }
}

function createdDirectories(env: UserEnvironment): string[] {
  return readState(directoriesPath(env), (value) => directoriesSchema(value), []);
}

function directoriesPath(env: UserEnvironment): string {
  return join(userReceipts(env), DIRECTORIES_FILE);
}
