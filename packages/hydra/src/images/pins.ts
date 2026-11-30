export const IMAGE_ARCHES = ["arm64", "amd64"] as const;

export type ImageArch = (typeof IMAGE_ARCHES)[number];

export type PinnedDownload = { sha256: string; url: string };

export type NodePin = { version: string } & { readonly [Arch in ImageArch]: PinnedDownload };

const RUNNER_VERSION = "2.338.2";
const BUN_VERSION = "1.4.5";
const RUNNER_RELEASES = `https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}`;
const BUN_RELEASES = `https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}`;
const DOCKER_APT = "https://download.docker.com/linux/ubuntu";

function nodePin(version: string, arm64: string, amd64: string): NodePin {
  const release = `https://nodejs.org/dist/v${version}/node-v${version}`;
  return {
    amd64: { sha256: amd64, url: `${release}-linux-x64.tar.xz` },
    arm64: { sha256: arm64, url: `${release}-linux-arm64.tar.xz` },
    version,
  };
}

export const LINUX_IMAGE_PINS = {
  base: {
    digest: "sha256:562111b88caa79c71391c0c4d3c2114a7d5c35915c20561fd893cb1e07929e6b",
    image: "docker.io/library/ubuntu:24.04",
  },
  bun: {
    amd64: {
      sha256: "94559b3b528995a49452f9f2404cec74f2efd7d06e0a000a8cd214b02c3666eb",
      url: `${BUN_RELEASES}/bun-linux-x64.zip`,
    },
    arm64: {
      sha256: "18656a3bf0ea5641f5796ae4213b75255579a70a0fded2f337933785568cdf84",
      url: `${BUN_RELEASES}/bun-linux-aarch64.zip`,
    },
    version: BUN_VERSION,
  },
  docker: {
    codename: "noble",
    key: { sha256: "1500c1f56fa9e26b9b8f42452a553675796ade0807cdce11975eb98170b3a570", url: `${DOCKER_APT}/gpg` },
    packages: {
      "containerd.io": "2.4.2-4~ubuntu.24.04~noble",
      "docker-buildx-plugin": "0.39.1-1~ubuntu.24.04~noble",
      "docker-ce": "5:29.10.1-1~ubuntu.24.04~noble",
      "docker-ce-cli": "5:29.10.1-1~ubuntu.24.04~noble",
    },
    repository: DOCKER_APT,
  },
  node: [
    nodePin(
      "22.23.5",
      "2babb9eb5264860d540849f4b064a6fbdebcdc323657d9d382ce23d313fd5e09",
      "cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8",
    ),
    nodePin(
      "24.22.3",
      "6e51a2ada00f0011cc266f65d98922b403d7ad88f809ca2aa615a5fe1ce6e86c",
      "4f2b175a6d53a5c617a80dba2676238a0688cef28c6da4eba35c7d844e66fcfb",
    ),
    nodePin(
      "26.13.1",
      "89e1853138db51e8b82d3e98ba9c0d3f2956a28e5e55ea1b7e12d25aae92d5dd",
      "5c063e46bab0fbc1c17cc445d7ff129cbdcd0471be6ed83b6ab864f8143bc864",
    ),
  ],
  runner: {
    amd64: {
      sha256: "baebf204307bac6193480852732f0aba2ae97b6c5597c244f4d5558390147c40",
      url: `${RUNNER_RELEASES}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz`,
    },
    arm64: {
      sha256: "670adb2f268fe21dcbb58b3db0e0aa9d5b3bddfe2c651481336e561ff86de945",
      url: `${RUNNER_RELEASES}/actions-runner-linux-arm64-${RUNNER_VERSION}.tar.gz`,
    },
    version: RUNNER_VERSION,
  },
} as const;

export const MACOS_RUNNER_PIN: PinnedDownload = {
  sha256: "25a065af409ffa317ab4d5a3b614dd15fc9c40f2172bc1b35a1b1258e919a388",
  url: `${RUNNER_RELEASES}/actions-runner-osx-arm64-${RUNNER_VERSION}.tar.gz`,
};

export function isImageArch(value: string): value is ImageArch {
  return (IMAGE_ARCHES as readonly string[]).includes(value);
}
