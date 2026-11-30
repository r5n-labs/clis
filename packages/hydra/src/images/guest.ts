import accept from "../../assets/guest/accept.sh" with { type: "text" };
import canary from "../../assets/guest/canary.sh" with { type: "text" };
import init from "../../assets/guest/init.sh" with { type: "text" };
import ready from "../../assets/guest/ready.sh" with { type: "text" };

export const GUEST_DIR = "/opt/hydra-guest";
export const GUEST_INIT = `${GUEST_DIR}/init`;
export const GUEST_ACCEPT = `${GUEST_DIR}/accept`;
export const GUEST_READY = `${GUEST_DIR}/ready`;
export const GUEST_CANARY = `${GUEST_DIR}/canary.sh`;
export const GUEST_LAYOUT_FILE = `${GUEST_DIR}/layout`;
export const GUEST_HOME_MANIFEST = `${GUEST_DIR}/home.manifest`;
export const GUEST_RUN_DIR = "/run/hydra";
export const GUEST_STATE_DIR = "/var/lib/hydra-guest";
export const RUNNER_USER = "runner";
export const RUNNER_UID = 1001;
export const RUNNER_HOME = `/home/${RUNNER_USER}`;
export const RUNNER_DIR = "/opt/actions-runner";
export const TOOL_CACHE_DIR = "/opt/hostedtoolcache";

const GUEST_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";
const JIT_WAIT_SECONDS = 900;
const DOCKER_WAIT_SECONDS = 120;
const SAFE_VALUE = /^[A-Za-z0-9_./:-]*$/;

export type GuestLayout = {
  docker: boolean;
  dockerWaitSeconds: number;
  homeManifest: string;
  jitWaitSeconds: number;
  path: string;
  runDir: string;
  runnerDir: string;
  runnerGid: number;
  runnerHome: string;
  runnerUid: number;
  runnerUser: string;
  stateDir: string;
};

export type GuestFile = { content: string; mode: number; name: string };

const EXECUTABLE = 0o555;
const READ_ONLY = 0o444;

export function guestLayout(docker: boolean): GuestLayout {
  return {
    docker,
    dockerWaitSeconds: DOCKER_WAIT_SECONDS,
    homeManifest: GUEST_HOME_MANIFEST,
    jitWaitSeconds: JIT_WAIT_SECONDS,
    path: GUEST_PATH,
    runDir: GUEST_RUN_DIR,
    runnerDir: RUNNER_DIR,
    runnerGid: RUNNER_UID,
    runnerHome: RUNNER_HOME,
    runnerUid: RUNNER_UID,
    runnerUser: RUNNER_USER,
    stateDir: GUEST_STATE_DIR,
  };
}

function renderLayout(layout: GuestLayout): string {
  const values: readonly [string, string | number][] = [
    ["PATH", layout.path],
    ["HYDRA_RUN_DIR", layout.runDir],
    ["HYDRA_STATE_DIR", layout.stateDir],
    ["HYDRA_RUNNER_DIR", layout.runnerDir],
    ["HYDRA_RUNNER_HOME", layout.runnerHome],
    ["HYDRA_RUNNER_USER", layout.runnerUser],
    ["HYDRA_RUNNER_UID", layout.runnerUid],
    ["HYDRA_RUNNER_GID", layout.runnerGid],
    ["HYDRA_HOME_MANIFEST", layout.homeManifest],
    ["HYDRA_JIT_WAIT_SECONDS", layout.jitWaitSeconds],
    ["HYDRA_DOCKER", layout.docker ? 1 : 0],
    ["HYDRA_DOCKER_WAIT_SECONDS", layout.dockerWaitSeconds],
  ];
  const lines = values.map(([name, value]) => `${name}='${safeValue(name, String(value))}'`);
  return `${[...lines, "export PATH"].join("\n")}\n`;
}

export function guestFiles(layout: GuestLayout): readonly GuestFile[] {
  return [
    { content: init, mode: EXECUTABLE, name: "init" },
    { content: accept, mode: EXECUTABLE, name: "accept" },
    { content: ready, mode: EXECUTABLE, name: "ready" },
    { content: canary, mode: EXECUTABLE, name: "canary.sh" },
    { content: renderLayout(layout), mode: READ_ONLY, name: "layout" },
  ];
}

function safeValue(name: string, value: string): string {
  if (!SAFE_VALUE.test(value)) throw new Error(`Refused guest layout value for ${name}: ${JSON.stringify(value)}`);
  return value;
}
