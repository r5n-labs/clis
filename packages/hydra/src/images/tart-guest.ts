import accept from "../../assets/tart/accept.sh" with { type: "text" };
import canary from "../../assets/tart/canary.sh" with { type: "text" };
import completed from "../../assets/tart/completed.sh" with { type: "text" };
import ramdisks from "../../assets/tart/ramdisks.sh" with { type: "text" };
import ready from "../../assets/tart/ready.sh" with { type: "text" };
import runner from "../../assets/tart/runner.sh" with { type: "text" };
import { TART_GUEST_DIR, TART_RUN_DIR } from "../drivers/tart/commands";
import type { GuestOs } from "../drivers/types";
import type { GuestFile } from "./guest";
import { LINUX_IMAGE_PINS, MACOS_RUNNER_PIN, type PinnedDownload } from "./pins";

export type TartGuestLayout = {
  guestOs: GuestOs;
  homeSkeleton: string;
  ramHomeMiB: number;
  ramRunMiB: number;
  ramTempMiB: number;
  runDir: string;
  runner: PinnedDownload;
  runnerDir: string;
  runnerGid: number;
  runnerHome: string;
  runnerUid: number;
  runnerUser: string;
  secretBearing: boolean;
  service: string;
};

export type ProvisionPlan = { dns: readonly string[]; layout: TartGuestLayout };

export const TART_RUNNER_DIR = "/opt/actions-runner";
export const MACOS_SERVICE = "org.r5nlabs.hydra.runner";
export const MACOS_RAMDISK_SERVICE = "org.r5nlabs.hydra.ramdisks";
export const LINUX_SERVICE = "hydra-runner.service";
export const LINUX_RAMDISK_SERVICE = "hydra-ramdisks.service";
export const RAM_RUN_MIB = 16;
export const RAM_HOME_MIB = 2048;
export const RAM_TEMP_MIB = 4096;
export const PROVISIONED_MARKER = "hydra-golden-provisioned";

const EXECUTABLE = 0o555;
const READ_ONLY = 0o444;
const SAFE_VALUE = /^[A-Za-z0-9_./:-]*$/;
const MACOS_RUNNER = { gid: 20, home: "/Users/admin", uid: 501, user: "admin" };
const LINUX_RUNNER = { gid: 1001, home: "/home/runner", uid: 1001, user: "runner" };

export function tartGuestLayout(guestOs: GuestOs, secretBearing: boolean): TartGuestLayout {
  const account = guestOs === "macos" ? MACOS_RUNNER : LINUX_RUNNER;
  return {
    guestOs,
    homeSkeleton: `${TART_GUEST_DIR}/home.skel`,
    ramHomeMiB: RAM_HOME_MIB,
    ramRunMiB: RAM_RUN_MIB,
    ramTempMiB: RAM_TEMP_MIB,
    runDir: TART_RUN_DIR,
    runner: guestOs === "macos" ? MACOS_RUNNER_PIN : LINUX_IMAGE_PINS.runner.arm64,
    runnerDir: TART_RUNNER_DIR,
    runnerGid: account.gid,
    runnerHome: account.home,
    runnerUid: account.uid,
    runnerUser: account.user,
    secretBearing,
    service: guestOs === "macos" ? MACOS_SERVICE : LINUX_SERVICE,
  };
}

export function tartGuestFiles(layout: TartGuestLayout): readonly GuestFile[] {
  return [
    { content: accept, mode: EXECUTABLE, name: "accept" },
    { content: ready, mode: EXECUTABLE, name: "ready" },
    { content: runner, mode: EXECUTABLE, name: "runner" },
    { content: ramdisks, mode: EXECUTABLE, name: "ramdisks" },
    { content: canary, mode: EXECUTABLE, name: "canary" },
    { content: completed, mode: EXECUTABLE, name: "completed" },
    { content: renderLayout(layout), mode: READ_ONLY, name: "layout" },
  ];
}

export function renderProvision(plan: ProvisionPlan): string {
  const { layout } = plan;
  const macos = layout.guestOs === "macos";
  const owner = macos ? "root:wheel" : "root:root";
  const files = tartGuestFiles(layout).flatMap((file) => [
    `printf '%s' '${Buffer.from(file.content).toString("base64")}' | base64 -d >${TART_GUEST_DIR}/${file.name}`,
    `chown ${owner} ${TART_GUEST_DIR}/${file.name}`,
    `chmod ${file.mode.toString(8)} ${TART_GUEST_DIR}/${file.name}`,
  ]);
  const dns = plan.dns.map((server) => safe("dns", server));
  const runnerDir = layout.runnerDir;
  const lines = [
    "#!/bin/sh",
    "set -eu",
    "umask 022",
    'check() { if command -v sha256sum >/dev/null 2>&1; then printf "%s  %s\\n" "$1" "$2" | sha256sum -c - >/dev/null; else printf "%s  %s\\n" "$1" "$2" | shasum -a 256 -c - >/dev/null; fi; }',
    ...(macos ? [] : linuxAccount(layout)),
    `mkdir -p ${TART_GUEST_DIR}`,
    `chown ${owner} ${TART_GUEST_DIR}`,
    `chmod 0755 ${TART_GUEST_DIR}`,
    ...files,
    `curl -fsSL -o /tmp/hydra-runner.tar.gz '${safe("runner", layout.runner.url)}'`,
    `check ${safe("sha256", layout.runner.sha256)} /tmp/hydra-runner.tar.gz`,
    `mkdir -p ${runnerDir}`,
    `tar -xzf /tmp/hydra-runner.tar.gz -C ${runnerDir}`,
    "rm -f /tmp/hydra-runner.tar.gz",
    ...(macos ? [] : [`${runnerDir}/bin/installdependencies.sh`]),
    `mkdir -p ${runnerDir}/_work/_temp`,
    `printf '%s\\n' 'ACTIONS_RUNNER_HOOK_JOB_STARTED=${TART_GUEST_DIR}/canary' 'ACTIONS_RUNNER_HOOK_JOB_COMPLETED=${TART_GUEST_DIR}/completed' >${runnerDir}/.env`,
    `chown -R ${layout.runnerUid}:${layout.runnerGid} ${runnerDir}`,
    ...(macos ? macosSystem(dns) : linuxSystem(layout, dns)),
    ...(layout.secretBearing ? skeleton(layout) : []),
    "sync",
    `echo ${PROVISIONED_MARKER}`,
  ];
  return `${lines.join("\n")}\n`;
}

function linuxAccount(layout: TartGuestLayout): string[] {
  return [
    `getent group ${layout.runnerGid} >/dev/null || groupadd --gid ${layout.runnerGid} ${layout.runnerUser}`,
    `id -u ${layout.runnerUser} >/dev/null 2>&1 || useradd --uid ${layout.runnerUid} --gid ${layout.runnerGid} --create-home --shell /bin/bash ${layout.runnerUser}`,
  ];
}

function macosSystem(dns: readonly string[]): string[] {
  const agent = `/Library/LaunchAgents/${MACOS_SERVICE}.plist`;
  const daemon = `/Library/LaunchDaemons/${MACOS_RAMDISK_SERVICE}.plist`;
  return [
    `cat >${agent} <<'PLIST'`,
    plist(MACOS_SERVICE, `${TART_GUEST_DIR}/runner`, "<key>LimitLoadToSessionType</key><string>Aqua</string>"),
    "PLIST",
    `cat >${daemon} <<'PLIST'`,
    plist(MACOS_RAMDISK_SERVICE, `${TART_GUEST_DIR}/ramdisks`, "<key>RunAtLoad</key><true/>"),
    "PLIST",
    `chown root:wheel ${agent} ${daemon}`,
    `chmod 0644 ${agent} ${daemon}`,
    "networksetup -listallnetworkservices | tail -n +2 | while IFS= read -r service; do",
    `  networksetup -setdnsservers "$service" ${dns.join(" ")} || :`,
    '  networksetup -setv6off "$service" || :',
    "done",
    "systemsetup -f -setremotelogin off >/dev/null 2>&1 || :",
    "mdutil -a -i off >/dev/null 2>&1 || :",
  ];
}

function linuxSystem(layout: TartGuestLayout, dns: readonly string[]): string[] {
  return [
    `cat >/etc/systemd/system/${LINUX_SERVICE} <<'UNIT'`,
    "[Unit]",
    `After=${LINUX_RAMDISK_SERVICE}`,
    "[Service]",
    "Type=simple",
    `User=${layout.runnerUser}`,
    `ExecStart=${TART_GUEST_DIR}/runner`,
    "NoNewPrivileges=yes",
    "UNIT",
    `cat >/etc/systemd/system/${LINUX_RAMDISK_SERVICE} <<'UNIT'`,
    "[Unit]",
    "DefaultDependencies=no",
    "After=local-fs.target",
    "[Service]",
    "Type=oneshot",
    "RemainAfterExit=yes",
    `ExecStart=${TART_GUEST_DIR}/ramdisks`,
    "[Install]",
    "WantedBy=multi-user.target",
    "UNIT",
    `systemctl enable ${LINUX_RAMDISK_SERVICE}`,
    "mkdir -p /etc/systemd/resolved.conf.d",
    `printf '[Resolve]\\nDNS=${dns.join(" ")}\\nDomains=~.\\n' >/etc/systemd/resolved.conf.d/hydra.conf`,
    "printf 'net.ipv6.conf.all.disable_ipv6=1\\nnet.ipv6.conf.default.disable_ipv6=1\\n' >/etc/sysctl.d/90-hydra.conf",
  ];
}

function skeleton(layout: TartGuestLayout): string[] {
  return [
    `rm -rf ${layout.homeSkeleton}`,
    `cp -Rp ${layout.runnerHome} ${layout.homeSkeleton}`,
    `chmod 0700 ${layout.homeSkeleton}`,
  ];
}

function plist(label: string, program: string, extra: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0"><dict>',
    `<key>Label</key><string>${label}</string>`,
    `<key>ProgramArguments</key><array><string>${program}</string></array>`,
    extra,
    "</dict></plist>",
  ].join("\n");
}

function renderLayout(layout: TartGuestLayout): string {
  const values: readonly [string, string | number][] = [
    ["PATH", "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"],
    ["HYDRA_OS", layout.guestOs],
    ["HYDRA_RUN_DIR", layout.runDir],
    ["HYDRA_RUNNER_DIR", layout.runnerDir],
    ["HYDRA_RUNNER_HOME", layout.runnerHome],
    ["HYDRA_RUNNER_USER", layout.runnerUser],
    ["HYDRA_RUNNER_UID", layout.runnerUid],
    ["HYDRA_RUNNER_GID", layout.runnerGid],
    ["HYDRA_SERVICE", layout.service],
    ["HYDRA_SECRET_BEARING", layout.secretBearing ? 1 : 0],
    ["HYDRA_HOME_SKELETON", layout.homeSkeleton],
    ["HYDRA_RAM_RUN_MIB", layout.ramRunMiB],
    ["HYDRA_RAM_HOME_MIB", layout.ramHomeMiB],
    ["HYDRA_RAM_TEMP_MIB", layout.ramTempMiB],
  ];
  const lines = values.map(([name, value]) => `${name}='${safe(name, String(value))}'`);
  return `${[...lines, "export PATH"].join("\n")}\n`;
}

function safe(name: string, value: string): string {
  if (!SAFE_VALUE.test(value)) throw new Error(`Refused guest value for ${name}: ${JSON.stringify(value)}`);
  return value;
}
