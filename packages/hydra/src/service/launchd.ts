import { lstatSync, readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { hydraArgv, SERVICE_PATH } from "../toolchain/layout";
import { QUARANTINE_ATTRIBUTE, shellQuote } from "../toolchain/script";
import type { ToolchainFinding } from "../toolchain/walk";
import { type PlistDict, renderPlist } from "./plist";

export type HostServiceOptions = { budget?: string };

export type FleetServiceOptions = {
  account: string;
  accountHome: string;
  fleet: string;
  home: string;
  socket?: string;
};

export type Service = { label: string; plist: string };

export type ServiceScriptOptions = { service: Service; stage: string };

export type InstalledServiceOptions = {
  directory?: string;
  owners?: readonly number[];
  quarantined?: (path: string) => Promise<boolean>;
};

export class ServiceOptionError extends Error {
  readonly _tag = "ServiceOptionError";

  constructor(
    readonly option: string,
    detail: string,
  ) {
    super(`${option} ${detail}`);
    this.name = "ServiceOptionError";
  }
}

export const SERVICE_LABEL_PREFIX = "org.r5nlabs.hydra";
export const HOST_SERVICE_LABEL = `${SERVICE_LABEL_PREFIX}.host`;
export const LAUNCH_DAEMONS = "/Library/LaunchDaemons";
export const HOST_SERVICE_LOG = "/var/log/hydra-host.log";
export const FLEET_SERVICE_LOG = "serve.log";

const ROOT_HOME = "/var/root";
const ROOT_UID = 0;
const THROTTLE_SECONDS = 30;
const HOST_EXIT_SECONDS = 30;
const FLEET_EXIT_SECONDS = 60;
const STOP_WAIT_SECONDS = 90;
const HOST_UMASK = 0o022;
const FLEET_UMASK = 0o077;
const GROUP_OR_OTHER_WRITABLE = 0o022;
const XATTR = "/usr/bin/xattr";
const XATTR_TIMEOUT_MS = 10_000;
const SYSTEM_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const CONTROL_CHARACTERS = /\p{Cc}/u;

export function fleetServiceLabel(fleet: string): string {
  return `${SERVICE_LABEL_PREFIX}.fleet.${fleet}`;
}

export function hostService(options: HostServiceOptions = {}): Service {
  const budget = options.budget === undefined ? [] : ["--budget", absolute("--budget", options.budget)];
  const plist: PlistDict = {
    Label: HOST_SERVICE_LABEL,
    ProgramArguments: [...hydraArgv(), "host", "serve", ...budget],
    EnvironmentVariables: { HOME: ROOT_HOME, PATH: SERVICE_PATH.join(":") },
    WorkingDirectory: "/",
    Umask: HOST_UMASK,
    RunAtLoad: true,
    KeepAlive: true,
    ThrottleInterval: THROTTLE_SECONDS,
    ExitTimeOut: HOST_EXIT_SECONDS,
    AbandonProcessGroup: false,
    StandardOutPath: HOST_SERVICE_LOG,
    StandardErrorPath: HOST_SERVICE_LOG,
  };
  return { label: HOST_SERVICE_LABEL, plist: renderPlist(plist) };
}

export function fleetService(options: FleetServiceOptions): Service {
  const home = absolute("the Hydra home", options.home);
  const socket = options.socket === undefined ? [] : ["--socket", absolute("--socket", options.socket)];
  const label = fleetServiceLabel(options.fleet);
  const log = join(home, FLEET_SERVICE_LOG);
  const plist: PlistDict = {
    Label: label,
    UserName: options.account,
    ProgramArguments: [...hydraArgv(), "serve", ...socket],
    EnvironmentVariables: {
      HOME: absolute("the account's home directory", options.accountHome),
      HYDRA_HOME: home,
      PATH: SERVICE_PATH.join(":"),
      TART_NO_AUTO_PRUNE: "1",
    },
    WorkingDirectory: "/",
    Umask: FLEET_UMASK,
    RunAtLoad: true,
    KeepAlive: true,
    ThrottleInterval: THROTTLE_SECONDS,
    ExitTimeOut: FLEET_EXIT_SECONDS,
    AbandonProcessGroup: true,
    StandardOutPath: log,
    StandardErrorPath: log,
  };
  return { label, plist: renderPlist(plist) };
}

export function renderServiceScript(options: ServiceScriptOptions): string {
  const stage = absolute("--stage", options.stage);
  const { label, plist } = options.service;
  const file = `${label}.plist`;
  const expected = new Bun.CryptoHasher("sha256").update(plist).digest("hex");
  return [
    "#!/bin/sh",
    "set -eu",
    "umask 022",
    `PATH=${SYSTEM_PATH}`,
    "export PATH",
    "cd /",
    "",
    `label=${shellQuote(label)}`,
    `staged=${shellQuote(join(stage, file))}`,
    `target=${shellQuote(join(LAUNCH_DAEMONS, file))}`,
    `expected=${expected}`,
    "",
    'fail() { echo "hydra service: $*" >&2; exit 1; }',
    "",
    '[ "$(id -u)" = 0 ] || fail "run this script as root"',
    '{ [ -f "$staged" ] && [ ! -L "$staged" ]; } || fail "$staged is missing or not a regular file"',
    `if xattr -p ${QUARANTINE_ATTRIBUTE} "$staged" >/dev/null 2>&1; then`,
    `  fail "$staged carries ${QUARANTINE_ATTRIBUTE}, and launchd refuses to load such property lists"`,
    "fi",
    "work=$(mktemp -d /tmp/hydra-service.XXXXXX)",
    "trap 'rm -rf \"$work\"' EXIT",
    'cat "$staged" > "$work/plist"',
    'actual=$(shasum -a 256 "$work/plist" | cut -d " " -f 1)',
    '[ "$actual" = "$expected" ] || fail "$staged has SHA-256 $actual, but hydra service print rendered $expected"',
    'plutil -lint -s "$work/plist" || fail "$staged is not a valid property list"',
    "",
    'if launchctl print "system/$label" >/dev/null 2>&1; then',
    '  echo "Stopping $label"',
    '  launchctl bootout "system/$label" || fail "launchctl could not stop $label"',
    "  waited=0",
    '  while launchctl print "system/$label" >/dev/null 2>&1; do',
    `    [ "$waited" -lt ${STOP_WAIT_SECONDS} ] || fail "$label did not stop within ${STOP_WAIT_SECONDS} s"`,
    "    sleep 1",
    "    waited=$((waited + 1))",
    "  done",
    "fi",
    'install -o root -g wheel -m 0644 "$work/plist" "$target"',
    `if xattr -p ${QUARANTINE_ATTRIBUTE} "$target" >/dev/null 2>&1; then fail "$target carries ${QUARANTINE_ATTRIBUTE}"; fi`,
    'launchctl bootstrap system "$target"',
    'echo "Loaded $label from $target"',
    "",
  ].join("\n");
}

export async function installedServiceFindings(options: InstalledServiceOptions = {}): Promise<ToolchainFinding[]> {
  const directory = options.directory ?? LAUNCH_DAEMONS;
  const owners = options.owners ?? [ROOT_UID];
  const quarantined = options.quarantined ?? hasQuarantine;
  let names: string[];
  try {
    names = readdirSync(directory).filter(
      (name) => name.startsWith(`${SERVICE_LABEL_PREFIX}.`) && name.endsWith(".plist"),
    );
  } catch {
    return [];
  }
  const findings: ToolchainFinding[] = [];
  for (const name of names.sort()) {
    const path = join(directory, name);
    const stats = lstatSync(path);
    const fix = "Install it again with the script from hydra service print --script";
    if (!stats.isFile()) findings.push({ detail: "is not a regular file", fix, path });
    else if (!owners.includes(stats.uid))
      findings.push({ detail: `is owned by uid ${stats.uid}, not root`, fix, path });
    else if ((stats.mode & GROUP_OR_OTHER_WRITABLE) !== 0) {
      findings.push({ detail: "is writable by its group or by other users", fix, path });
    }
    if (stats.isFile() && (await quarantined(path))) {
      findings.push({ detail: `carries ${QUARANTINE_ATTRIBUTE}, so launchd will not load it`, fix, path });
    }
  }
  return findings;
}

export async function hasQuarantine(path: string): Promise<boolean> {
  if (process.platform !== "darwin") return false;
  const proc = Bun.spawn([XATTR, "-p", QUARANTINE_ATTRIBUTE, path], {
    stderr: "ignore",
    stdin: "ignore",
    stdout: "ignore",
    timeout: XATTR_TIMEOUT_MS,
  });
  return (await proc.exited) === 0;
}

function absolute(option: string, path: string): string {
  if (isAbsolute(path) && !CONTROL_CHARACTERS.test(path)) return path;
  throw new ServiceOptionError(option, "must be an absolute path without control characters");
}
