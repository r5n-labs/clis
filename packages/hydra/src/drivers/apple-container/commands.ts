import { GUEST_ACCEPT, GUEST_INIT, GUEST_READY, GUEST_RUN_DIR } from "../../images/guest";
import type { SlotSpec } from "../types";
import { FLEET_LABEL } from "./networks";

export const POOL_LABEL = "org.r5nlabs.hydra.pool";
export const SECRET_BEARING_LABEL = "org.r5nlabs.hydra.secret-bearing";

export const PLAIN_CAPABILITIES = ["SETGID", "SETUID"] as const;

export const DOCKER_CAPABILITIES = [
  "AUDIT_WRITE",
  "CHOWN",
  "DAC_OVERRIDE",
  "FOWNER",
  "FSETID",
  "KILL",
  "MKNOD",
  "NET_ADMIN",
  "NET_BIND_SERVICE",
  "NET_RAW",
  "SETFCAP",
  "SETGID",
  "SETPCAP",
  "SETUID",
  "SYS_ADMIN",
  "SYS_CHROOT",
  "SYS_PTRACE",
] as const;

export const RUNNER_PROCESS = "Runner.Listener";
export const WORKER_PROCESS = "Runner.Worker";

const STOP_GRACE_SECONDS = 30;
const PROCESS_NAMES_SCRIPT =
  'for f in /proc/[0-9]*/comm; do IFS= read -r n <"$f" && printf "%s\\n" "$n"; done 2>/dev/null; exit 0';

export type CreatePlan = { dns: readonly string[]; fleet: string; network: string; spec: SlotSpec };

export function createArgs(plan: CreatePlan): string[] {
  const { spec } = plan;
  const capabilities = spec.docker ? DOCKER_CAPABILITIES : PLAIN_CAPABILITIES;
  return [
    "create",
    "--name",
    spec.name,
    "--network",
    plan.network,
    "--cpus",
    String(spec.cpus),
    "--memory",
    `${spec.memoryMiB}M`,
    ...plan.dns.flatMap((server) => ["--dns", server]),
    "--label",
    `${FLEET_LABEL}=${plan.fleet}`,
    "--label",
    `${POOL_LABEL}=${spec.pool}`,
    "--label",
    `${SECRET_BEARING_LABEL}=${spec.secretBearing}`,
    "--cap-drop",
    "ALL",
    ...capabilities.flatMap((capability) => ["--cap-add", capability]),
    "--tmpfs",
    GUEST_RUN_DIR,
    ...(spec.foreignArch ? ["--rosetta"] : []),
    spec.image,
    GUEST_INIT,
  ];
}

export function startArgs(name: string): string[] {
  return ["start", name];
}

export function readyArgs(name: string): string[] {
  return ["exec", name, GUEST_READY];
}

export function acceptArgs(name: string): string[] {
  return ["exec", "--interactive", name, GUEST_ACCEPT];
}

export function processNamesArgs(name: string): string[] {
  return ["exec", name, "/bin/sh", "-c", PROCESS_NAMES_SCRIPT];
}

export function stopArgs(name: string): string[] {
  return ["stop", "--time", String(STOP_GRACE_SECONDS), name];
}

export function deleteArgs(name: string): string[] {
  return ["delete", "--force", name];
}

export function logsArgs(name: string): string[] {
  return ["logs", name];
}
