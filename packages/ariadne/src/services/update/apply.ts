import { existsSync } from "node:fs";
import { join } from "node:path";
import { Exit, errorMessage, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { type UserEnvironment, userHome, userState } from "../integrations/user-paths";
import { globalInstallCommand, type InstallMethod, updateArgv } from "./installer";
import { isPrerelease } from "./version";

export type ManagerRun = { argv: string[]; cwd: string };

type Place = { cwd: string; env: UserEnvironment };

export const MANIFEST_FILE = "user-install.json";
export const USER_INSTALL_ARGS = ["install", "--scope", "user"];

const LATEST_TAG = "latest";
const NEXT_TAG = "next";
const ARI_BINARY = "ari";
const VERSION_FLAG = "--version";
const VERSION_TIMEOUT_MS = 5000;
const VERSION_PATTERN = /\d+\.\d+\.\d+[\w.+-]*/;
const COMMON_METHODS: readonly InstallMethod[] = ["bun", "npm"];

export function userInstallPresent(env: UserEnvironment = process.env): boolean {
  return existsSync(join(userState(env), MANIFEST_FILE));
}

export function targetVersion(current: string, latest: string | null): string {
  return latest ?? (isPrerelease(current) ? NEXT_TAG : LATEST_TAG);
}

export function requireMethod(method: InstallMethod | null, entry: string): InstallMethod {
  if (method !== null) return method;
  const commands = COMMON_METHODS.map((candidate) => `'${globalInstallCommand(candidate)}@latest'`).join(" or ");
  throw new Exit(
    `ari runs from ${entry}, which no package manager that ari knows installed, so it cannot update itself`,
    `Update the copy that you run by hand, for example with ${commands}`,
    FAILURE_EXIT_CODE,
    { tag: "UpdateMethodUnknown" },
  );
}

export function managerRun(method: InstallMethod, version: string, env: UserEnvironment = process.env): ManagerRun {
  return { argv: updateArgv(method, version), cwd: userHome(env) };
}

export async function runManager({ argv, cwd }: ManagerRun, env: UserEnvironment = process.env): Promise<void> {
  const [program, ...rest] = argv;
  const command = argv.join(" ");
  const path = program === undefined ? null : Bun.which(program, { PATH: env.PATH ?? "" });
  if (path === null) {
    throw new Exit(
      `'${command}' cannot start: ${program ?? ""} is not on PATH`,
      `Run '${command}' yourself`,
      FAILURE_EXIT_CODE,
      { tag: "UpdateFailed" },
    );
  }
  const exitCode = await inheritedRun([path, ...rest], { cwd, env }, `'${command}'`, "UpdateFailed");
  if (exitCode === 0) return;
  throw new Exit(
    `'${command}' exited ${exitCode}, so ari was not updated`,
    `Read the package manager's output above, then run '${command}' again`,
    FAILURE_EXIT_CODE,
    { tag: "UpdateFailed" },
  );
}

export async function continueUserInstall(expected: string | null, env: UserEnvironment = process.env): Promise<void> {
  const cwd = userHome(env);
  const path = Bun.which(ARI_BINARY, { PATH: env.PATH ?? "" });
  const again = `${ARI_BINARY} ${USER_INSTALL_ARGS.join(" ")}`;
  if (path === null) throw notOnPath(`no ${ARI_BINARY} is on PATH after the update`, again);
  const reported = await versionAt(path, { cwd, env });
  if (reported === null) throw notOnPath(`${path} did not report a version after the update`, again);
  if (expected !== null && reported !== expected) {
    throw notOnPath(`${path} is Ariadne ${reported}, not the ${expected} that was just installed`, again);
  }
  const exitCode = await inheritedRun(
    [path, ...USER_INSTALL_ARGS],
    { cwd, env },
    `'${again}'`,
    "UpdateUserInstallFailed",
  );
  if (exitCode === 0) return;
  throw new Exit(
    `ari was updated, but '${again}' exited ${exitCode}`,
    `Run '${again}' again to bring the user-scope hooks up to date`,
    FAILURE_EXIT_CODE,
    { tag: "UpdateUserInstallFailed" },
  );
}

function notOnPath(problem: string, again: string): Exit {
  return new Exit(
    `${problem}, so ari did not continue with the user-scope install`,
    `Put the updated ari first on PATH, then run '${again}' with it`,
    FAILURE_EXIT_CODE,
    { tag: "UpdateNotOnPath" },
  );
}

async function inheritedRun(argv: readonly string[], place: Place, what: string, tag: string): Promise<number> {
  try {
    const child = Bun.spawn([...argv], {
      cwd: place.cwd,
      env: { ...place.env },
      stderr: "inherit",
      stdin: "inherit",
      stdout: "inherit",
    });
    return await child.exited;
  } catch (error) {
    throw new Exit(`${what} cannot start (${errorMessage(error)})`, `Run ${what} yourself`, FAILURE_EXIT_CODE, {
      cause: error,
      tag,
    });
  }
}

async function versionAt(path: string, place: Place): Promise<string | null> {
  try {
    const child = Bun.spawn([path, VERSION_FLAG], {
      cwd: place.cwd,
      env: { ...place.env },
      stderr: "ignore",
      stdin: "ignore",
      stdout: "pipe",
      timeout: VERSION_TIMEOUT_MS,
    });
    const [output, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    return exitCode === 0 ? (VERSION_PATTERN.exec(output)?.[0] ?? null) : null;
  } catch {
    return null;
  }
}
