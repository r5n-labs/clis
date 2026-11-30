import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type ToolchainLayout, toolchainLayout } from "../../src/toolchain";
import { tempRoot } from "./host";

const ROOT_UID = 0;
const SOFTNET_MODE = 0o4750;
const MANIFEST_MODE = 0o644;
const PLAIN_MODE = 0o755;

export type ToolchainFixture = { layout: ToolchainLayout; owners: number[]; pathDirs: string[]; root: string };

export function toolchainFile(path: string, content: string, mode = PLAIN_MODE): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  chmodSync(path, mode);
}

export function sha256(content: string): string {
  return new Bun.CryptoHasher("sha256").update(content).digest("hex");
}

export function installedToolchain(roots: string[], options: { unrecorded?: boolean } = {}): ToolchainFixture {
  const root = tempRoot(roots, "hydra-walk-");
  const layout = toolchainLayout(join(root, "opt/hydra"), join(root, "usr/local"));
  const tart = join(layout.prefix, "tart.app/Contents/MacOS/tart");
  const container = join(layout.containerRoot, "bin/container");
  const files: Record<string, string> = {
    [layout.bun]: "bun",
    [layout.cli]: "cli",
    [layout.hydra]: "wrapper",
    [layout.softnet]: "softnet",
    [container]: "container",
    [tart]: "tart",
  };
  for (const [path, content] of Object.entries(files)) toolchainFile(path, content);
  chmodSync(layout.softnet, SOFTNET_MODE);
  symlinkSync(tart, layout.tart);
  const lines = Object.entries(files)
    .filter(([path]) => !(options.unrecorded && path === container))
    .map(([path, content]) => `${sha256(content)}  ${path}\n`);
  toolchainFile(layout.manifest, lines.join(""), MANIFEST_MODE);
  const owners = [ROOT_UID, process.getuid?.() ?? ROOT_UID];
  return { layout, owners, pathDirs: [join(layout.prefix, "bin"), join(layout.containerRoot, "bin")], root };
}
