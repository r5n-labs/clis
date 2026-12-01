import { name, version } from "../../package.json";

export const TOOLCHAIN_PREFIX = "/opt/hydra";
export const TOOLCHAIN_BIN = `${TOOLCHAIN_PREFIX}/bin`;
export const APPLE_CONTAINER_ROOT = "/usr/local";

export const SERVICE_PATH: readonly string[] = [
  TOOLCHAIN_BIN,
  `${APPLE_CONTAINER_ROOT}/bin`,
  "/usr/bin",
  "/bin",
  "/usr/sbin",
  "/sbin",
];

export const BUN_RUNTIME_FLAGS: readonly string[] = ["--no-env-file", "--no-install"];

export const HYDRA_PACKAGE = name;
export const HYDRA_VERSION = version;

export type ToolchainLayout = {
  bun: string;
  cli: string;
  containerRoot: string;
  hydra: string;
  manifest: string;
  prefix: string;
  softnet: string;
  tart: string;
};

export function toolchainLayout(prefix = TOOLCHAIN_PREFIX, containerRoot = APPLE_CONTAINER_ROOT): ToolchainLayout {
  return {
    bun: `${prefix}/bin/bun`,
    cli: `${prefix}/lib/hydra/${HYDRA_VERSION}/dist/cli.js`,
    containerRoot,
    hydra: `${prefix}/bin/hydra`,
    manifest: `${prefix}/etc/toolchain.sha256`,
    prefix,
    softnet: `${prefix}/bin/softnet`,
    tart: `${prefix}/bin/tart`,
  };
}

export function hydraArgv(layout: ToolchainLayout = toolchainLayout()): string[] {
  return [layout.bun, ...BUN_RUNTIME_FLAGS, layout.cli];
}
