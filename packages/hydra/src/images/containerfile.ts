import {
  GUEST_ACCEPT,
  GUEST_CANARY,
  GUEST_DIR,
  GUEST_HOME_MANIFEST,
  GUEST_INIT,
  GUEST_LAYOUT_FILE,
  GUEST_READY,
  GUEST_STATE_DIR,
  RUNNER_DIR,
  RUNNER_HOME,
  RUNNER_UID,
  RUNNER_USER,
  TOOL_CACHE_DIR,
} from "./guest";
import { type ImageArch, LINUX_IMAGE_PINS, type PinnedDownload } from "./pins";

export type LinuxImageOptions = { arch: ImageArch; docker: boolean };

export const GUEST_CONTEXT_DIR = "guest";
export const CONTAINERFILE = "Containerfile";

const BASE_PACKAGES = ["ca-certificates", "curl", "git", "jq", "tar", "unzip", "util-linux", "xz-utils", "zstd"];
const TOOL_CACHE_ARCH: Record<ImageArch, string> = { amd64: "x64", arm64: "arm64" };
const APT_INSTALL = "apt-get install -y --no-install-recommends";
const APT_CLEAN = "rm -rf /var/lib/apt/lists/*";
const DOCKER_KEYRING = "/etc/apt/keyrings/docker.asc";

export function renderContainerfile(options: LinuxImageOptions): string {
  const { arch, docker } = options;
  const pins = LINUX_IMAGE_PINS;
  const lines = [
    `FROM ${pins.base.image}@${pins.base.digest}`,
    "ARG DEBIAN_FRONTEND=noninteractive",
    run(["apt-get update", `${APT_INSTALL} ${BASE_PACKAGES.join(" ")}`, APT_CLEAN]),
    run([
      `groupadd --gid ${RUNNER_UID} ${RUNNER_USER}`,
      `useradd --uid ${RUNNER_UID} --gid ${RUNNER_UID} --create-home --shell /bin/bash ${RUNNER_USER}`,
    ]),
    run([
      ...fetch(pins.runner[arch], "/tmp/runner.tar.gz"),
      `mkdir -p ${RUNNER_DIR}`,
      `tar -xzf /tmp/runner.tar.gz -C ${RUNNER_DIR}`,
      "rm /tmp/runner.tar.gz",
      "apt-get update",
      `${RUNNER_DIR}/bin/installdependencies.sh`,
      APT_CLEAN,
      `chown -R ${RUNNER_UID}:${RUNNER_UID} ${RUNNER_DIR}`,
    ]),
    run([
      ...fetch(pins.bun[arch], "/tmp/bun.zip"),
      "unzip -q /tmp/bun.zip -d /tmp/bun",
      "install -o 0 -g 0 -m 0755 /tmp/bun/*/bun /usr/local/bin/bun",
      "ln -s bun /usr/local/bin/bunx",
      "rm -rf /tmp/bun /tmp/bun.zip",
    ]),
    ...pins.node.map((node) => {
      const target = `${TOOL_CACHE_DIR}/node/${node.version}/${TOOL_CACHE_ARCH[arch]}`;
      return run([
        ...fetch(node[arch], "/tmp/node.tar.xz"),
        `mkdir -p ${target}`,
        `tar -xJf /tmp/node.tar.xz --strip-components=1 -C ${target}`,
        `touch ${target}.complete`,
        "rm /tmp/node.tar.xz",
      ]);
    }),
    run([`chown -R ${RUNNER_UID}:${RUNNER_UID} ${TOOL_CACHE_DIR}`]),
    ...(docker ? [dockerStep(arch)] : []),
    `COPY ${GUEST_CONTEXT_DIR}/ ${GUEST_DIR}/`,
    run([
      `chown -R 0:0 ${GUEST_DIR}`,
      `chmod 0755 ${GUEST_DIR}`,
      `chmod 0555 ${GUEST_INIT} ${GUEST_ACCEPT} ${GUEST_READY} ${GUEST_CANARY}`,
      `chmod 0444 ${GUEST_LAYOUT_FILE}`,
      `install -d -o ${RUNNER_UID} -g ${RUNNER_UID} -m 0700 ${GUEST_STATE_DIR}`,
      `cd ${RUNNER_HOME}`,
      `find . -mindepth 1 | LC_ALL=C sort > ${GUEST_HOME_MANIFEST}`,
      `chmod 0444 ${GUEST_HOME_MANIFEST}`,
      "cd /",
      "test ! -e /usr/bin/sudo",
      "setpriv --help > /dev/null",
      `test "$(id -u ${RUNNER_USER})" = ${RUNNER_UID}`,
      `test "$(id -g ${RUNNER_USER})" = ${RUNNER_UID}`,
    ]),
    `ENV LANG=C.UTF-8 RUNNER_TOOL_CACHE=${TOOL_CACHE_DIR} AGENT_TOOLSDIRECTORY=${TOOL_CACHE_DIR} ACTIONS_RUNNER_HOOK_JOB_STARTED=${GUEST_CANARY}`,
    `LABEL ${imageLabels(options)
      .map(([key, value]) => `${key}="${value}"`)
      .join(" ")}`,
    "WORKDIR /",
    `CMD ["${GUEST_INIT}"]`,
  ];
  return `${lines.join("\n")}\n`;
}

export function imageLabels(options: LinuxImageOptions): readonly [string, string][] {
  return [
    ["org.r5nlabs.hydra.image", "runner-linux"],
    ["org.r5nlabs.hydra.variant", options.docker ? "docker" : "plain"],
    ["org.r5nlabs.hydra.runner", LINUX_IMAGE_PINS.runner.version],
  ];
}

function dockerStep(arch: ImageArch): string {
  const docker = LINUX_IMAGE_PINS.docker;
  const packages = Object.entries(docker.packages).map(([name, version]) => `${name}=${version}`);
  return run([
    "install -d -m 0755 /etc/apt/keyrings",
    ...fetch(docker.key, DOCKER_KEYRING),
    `chmod 0644 ${DOCKER_KEYRING}`,
    `echo "deb [arch=${arch} signed-by=${DOCKER_KEYRING}] ${docker.repository} ${docker.codename} stable" > /etc/apt/sources.list.d/docker.list`,
    "apt-get update",
    `${APT_INSTALL} ${packages.join(" ")}`,
    APT_CLEAN,
    `usermod -aG docker ${RUNNER_USER}`,
  ]);
}

function fetch(download: PinnedDownload, target: string): readonly string[] {
  return [
    `curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --tlsv1.2 --retry 3 --output ${target} ${download.url}`,
    `echo "${download.sha256}  ${target}" | sha256sum --check --strict -`,
  ];
}

function run(commands: readonly string[]): string {
  return `RUN set -eu; \\\n    ${commands.join(" \\\n    && ")}`;
}
