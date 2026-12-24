import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { number, object, optional, string } from "banditypes";

export const DEFERRED_STARTUP_ENV = "R5N_DEFERRED_STARTUP_DIR";

const REQUEST_SUFFIX = ".json";
const UNSAFE_FILE_CHARACTERS = /[^\w.-]/g;

export type StartupRequest = {
  directory: string;
  main: string;
  maxRssMb?: number;
  maxStartupMs?: number;
  packageName: string;
};

const requestSchema = object<StartupRequest>({
  directory: string(),
  main: string(),
  maxRssMb: number().or(optional()),
  maxStartupMs: number().or(optional()),
  packageName: string(),
});

export function deferredStartupDirectory(): string | undefined {
  const directory = process.env[DEFERRED_STARTUP_ENV];
  return directory ? directory : undefined;
}

export function queueStartupCheck(directory: string, request: StartupRequest): string {
  const path = join(directory, `${request.packageName.replace(UNSAFE_FILE_CHARACTERS, "_")}${REQUEST_SUFFIX}`);
  writeFileSync(path, JSON.stringify(request));
  return path;
}

export function readStartupChecks(directory: string): StartupRequest[] {
  return readdirSync(directory)
    .filter((name) => name.endsWith(REQUEST_SUFFIX))
    .sort()
    .map((name) => readRequest(join(directory, name)));
}

function readRequest(path: string): StartupRequest {
  try {
    return requestSchema(JSON.parse(readFileSync(path, "utf8")));
  } catch (cause) {
    throw new Error(`Startup check failed: the deferred startup check ${path} cannot be read`, { cause });
  }
}
