import { RUNNER_DIR } from "../../images/guest";

export const TART_GUEST_DIR = "/opt/hydra-guest";
export const TART_ACCEPT = `${TART_GUEST_DIR}/accept`;
export const TART_READY = `${TART_GUEST_DIR}/ready`;
export const TART_RUN_DIR = "/var/run/hydra";
export const TART_EXIT_FILE = `${TART_RUN_DIR}/exit`;
export const ROSETTA_TAG = "rosetta";
export const STOP_GRACE_SECONDS = 30;

const EXIT_PREFIX = "exit=";
const PROBE_SCRIPT = `ps -axo comm= 2>/dev/null; if [ -f ${TART_EXIT_FILE} ]; then printf '${EXIT_PREFIX}%s\\n' "$(cat ${TART_EXIT_FILE})"; fi; exit 0`;
const LOG_SCRIPT = `f=$(ls -t ${RUNNER_DIR}/_diag/Runner_*.log 2>/dev/null | head -n 1); if [ -n "$f" ]; then cat "$f"; fi; exit 0`;

export type RunPlan = { blocks: readonly string[]; name: string; rosetta: boolean };

export type GuestProbe = { exitCode: number | undefined; processes: readonly string[] };

export function cloneArgs(source: string, name: string): string[] {
  return ["clone", source, name];
}

export function setArgs(name: string, cpus: number, memoryMiB: number, diskGiB: number): string[] {
  return ["set", name, "--cpu", String(cpus), "--memory", String(memoryMiB), "--disk-size", String(diskGiB)];
}

export function runArgs(plan: RunPlan): string[] {
  return [
    "run",
    "--no-graphics",
    "--no-audio",
    "--net-softnet",
    `--net-softnet-block=${plan.blocks.join(",")}`,
    ...(plan.rosetta ? [`--rosetta=${ROSETTA_TAG}`] : []),
    plan.name,
  ];
}

export function readyArgs(name: string): string[] {
  return ["exec", name, TART_READY];
}

export function acceptArgs(name: string): string[] {
  return ["exec", "-i", name, TART_ACCEPT];
}

export function probeArgs(name: string): string[] {
  return ["exec", name, "/bin/sh", "-c", PROBE_SCRIPT];
}

export function logArgs(name: string): string[] {
  return ["exec", name, "/bin/sh", "-c", LOG_SCRIPT];
}

export function stopArgs(name: string): string[] {
  return ["stop", "--timeout", String(STOP_GRACE_SECONDS), name];
}

export function deleteArgs(name: string): string[] {
  return ["delete", name];
}

export function versionArgs(): string[] {
  return ["--version"];
}

export function parseProbe(stdout: string): GuestProbe {
  let exitCode: number | undefined;
  const processes: string[] = [];
  for (const line of stdout.split("\n").map((text) => text.trim())) {
    if (line.startsWith(EXIT_PREFIX)) {
      const code = Number(line.slice(EXIT_PREFIX.length));
      exitCode = Number.isSafeInteger(code) ? code : -1;
      continue;
    }
    if (line) processes.push(line.slice(line.lastIndexOf("/") + 1));
  }
  return { exitCode, processes };
}
