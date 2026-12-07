import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";

export type ServiceKind = "launchd" | "systemd";

export type ServiceDefinition = {
  arguments: readonly string[];
  environment: Record<string, string>;
  label: string;
  logPath: string;
  userName: string;
};

export type ServicePlacement = { kind: ServiceKind; path: string };

export const LABEL_PREFIX = "org.r5nlabs.hydra";
export const FORWARDED_ENVIRONMENT = ["HYDRA_DISCORD_API_URL", "HYDRA_GITHUB_API_URL", "LANG"] as const;

const LABEL_HASH_LENGTH = 8;
const THROTTLE_SECONDS = 10;
const SYSTEMD_RESTART_SECONDS = 10;
const LOG_FILE = "supervisor.log";
const SUPERVISOR_DIR = "supervisor";

export function serviceKind(platform: NodeJS.Platform = process.platform): ServiceKind | undefined {
  if (platform === "darwin") return "launchd";
  if (platform === "linux") return "systemd";
  return undefined;
}

export function serviceLabel(home: string, defaultHome: string): string {
  if (home === defaultHome) return LABEL_PREFIX;
  const digest = createHash("sha256").update(home).digest("hex").slice(0, LABEL_HASH_LENGTH);
  return `${LABEL_PREFIX}.${digest}`;
}

export function servicePlacement(kind: ServiceKind, label: string, userHome = homedir()): ServicePlacement {
  return kind === "launchd"
    ? { kind, path: join(userHome, "Library/LaunchAgents", `${label}.plist`) }
    : { kind, path: join(userHome, ".config/systemd/user", `${label}.service`) };
}

export function daemonPath(label: string): string {
  return join("/Library/LaunchDaemons", `${label}.plist`);
}

export function supervisorLogPath(home: string): string {
  return join(home, SUPERVISOR_DIR, LOG_FILE);
}

export function serviceEnvironment(
  env: Record<string, string | undefined>,
  userHome = homedir(),
): Record<string, string> {
  const forwarded = FORWARDED_ENVIRONMENT.flatMap((name) => {
    const value = env[name];
    return value ? [[name, value] as const] : [];
  });
  return { HOME: userHome, PATH: env.PATH ?? "/usr/bin:/bin:/usr/sbin:/sbin", ...Object.fromEntries(forwarded) };
}

export function renderLaunchd(definition: ServiceDefinition, options: { daemon?: boolean } = {}): string {
  const environment = Object.entries(definition.environment)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `    <key>${xml(name)}</key>\n    <string>${xml(value)}</string>`)
    .join("\n");
  const program = definition.arguments.map((argument) => `    <string>${xml(argument)}</string>`).join("\n");
  const userName = options.daemon ? `  <key>UserName</key>\n  <string>${xml(definition.userName)}</string>\n` : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${xml(definition.label)}</string>
${userName}  <key>ProgramArguments</key>
  <array>
${program}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
${environment}
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>${THROTTLE_SECONDS}</integer>
  <key>AbandonProcessGroup</key>
  <true/>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>${xml(definition.logPath)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(definition.logPath)}</string>
</dict>
</plist>
`;
}

export function renderSystemd(definition: ServiceDefinition): string {
  const environment = Object.entries(definition.environment)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, value]) => `Environment=${systemdQuote(`${name}=${value}`, false)}`)
    .join("\n");
  return `[Unit]
Description=Hydra runner supervisor (${definition.label})
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=${definition.arguments.map((argument) => systemdQuote(argument, true)).join(" ")}
${environment}
Restart=always
RestartSec=${SYSTEMD_RESTART_SECONDS}
KillMode=process
StandardOutput=append:${definition.logPath}
StandardError=append:${definition.logPath}

[Install]
WantedBy=default.target
`;
}

export function render(kind: ServiceKind, definition: ServiceDefinition, options: { daemon?: boolean } = {}): string {
  return kind === "launchd" ? renderLaunchd(definition, options) : renderSystemd(definition);
}

function xml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function systemdQuote(value: string, expandsVariables: boolean): string {
  const escaped = value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%");
  return `"${expandsVariables ? escaped.replaceAll("$", () => "$$") : escaped}"`;
}
