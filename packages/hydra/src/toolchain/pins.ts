import { APPLE_CONTAINER_VERSION } from "../drivers/apple-container/driver";
import { LINUX_IMAGE_PINS } from "../images/pins";
import { HYDRA_PACKAGE, HYDRA_VERSION } from "./layout";

export type DigestAlgorithm = "sha256" | "sha512";

export type ToolchainArtefact = {
  algorithm: DigestAlgorithm;
  digest: string;
  file: string;
  url: string;
  version: string;
};

export type ToolchainPins = {
  bun: ToolchainArtefact;
  container: ToolchainArtefact;
  hydra: ToolchainArtefact;
  softnet: ToolchainArtefact;
  tart: ToolchainArtefact;
};

export class IntegrityError extends Error {
  readonly _tag = "IntegrityError";

  constructor(readonly integrity: string) {
    super(`"${integrity}" is not an npm sha512 integrity value`);
    this.name = "IntegrityError";
  }
}

export const APPLE_CONTAINER_SIGNER = "Developer ID Installer: Apple Inc. - Containerization (UPBK2H6LZM)";

const BUN_VERSION = LINUX_IMAGE_PINS.bun.version;
const TART_VERSION = "2.42.0";
const SOFTNET_VERSION = "0.26.0";
const REGISTRY = "https://registry.npmjs.org";
const SHA512_BYTES = 64;
const SRI_SHA512 = /^sha512-([A-Za-z0-9+/]{86}==)$/;

const BUN: ToolchainArtefact = {
  algorithm: "sha256",
  digest: "b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10",
  file: "bun-darwin-aarch64.zip",
  url: `https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/bun-darwin-aarch64.zip`,
  version: BUN_VERSION,
};

const CONTAINER: ToolchainArtefact = {
  algorithm: "sha256",
  digest: "b6739caf3d47ca53a78f1a7edf32521420a75c7941838c3cefa75f30b80f5a97",
  file: `container-${APPLE_CONTAINER_VERSION}-installer-signed.pkg`,
  url: `https://github.com/apple/container/releases/download/${APPLE_CONTAINER_VERSION}/container-${APPLE_CONTAINER_VERSION}-installer-signed.pkg`,
  version: APPLE_CONTAINER_VERSION,
};

const TART: ToolchainArtefact = {
  algorithm: "sha256",
  digest: "a95dda214b5f676298430d665a8174992e6b300dd20c653385b60481ae819ddf",
  file: "tart.tar.gz",
  url: `https://github.com/openai/tart/releases/download/${TART_VERSION}/tart.tar.gz`,
  version: TART_VERSION,
};

const SOFTNET: ToolchainArtefact = {
  algorithm: "sha256",
  digest: "8469759f9cdfaaba52a150b629877985129308461702bc074c3ad7727837db82",
  file: "softnet.tar.gz",
  url: `https://github.com/openai/softnet/releases/download/${SOFTNET_VERSION}/softnet.tar.gz`,
  version: SOFTNET_VERSION,
};

export function toolchainPins(integrity: string): ToolchainPins {
  const basename = HYDRA_PACKAGE.split("/").pop() as string;
  const file = `${basename}-${HYDRA_VERSION}.tgz`;
  return {
    bun: BUN,
    container: CONTAINER,
    hydra: {
      algorithm: "sha512",
      digest: integrityHex(integrity),
      file,
      url: `${REGISTRY}/${HYDRA_PACKAGE}/-/${file}`,
      version: HYDRA_VERSION,
    },
    softnet: SOFTNET,
    tart: TART,
  };
}

export function integrityHex(integrity: string): string {
  const match = SRI_SHA512.exec(integrity.trim());
  const bytes = match ? Buffer.from(match[1] as string, "base64") : undefined;
  if (!bytes || bytes.length !== SHA512_BYTES) throw new IntegrityError(integrity);
  return bytes.toString("hex");
}

export function artefactLines(pins: ToolchainPins): string {
  return Object.values(pins)
    .map((artefact) => `${artefact.file} ${artefact.algorithm} ${artefact.digest} ${artefact.url}\n`)
    .join("");
}
