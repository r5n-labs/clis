import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fakeContainerTool } from "./helpers/fake-container";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const EXECUTABLE_MODE = 0o755;
const SUCCESS = 0;
const FAILURE = 1;
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

type Host = { arch: string; kernel: string; version: string };

const MAC: Host = { arch: "arm64", kernel: "Darwin", version: "27.2.1" };

function fixture(host: Host) {
  const root = mkdtempSync(join(tmpdir(), "hydra-driver-"));
  roots.push(root);
  const bin = join(root, "bin");
  const home = join(root, "home");
  mkdirSync(bin);
  mkdirSync(home);
  writeFileSync(
    join(bin, "uname"),
    `#!/bin/sh\ncase "$1" in\n  -s) echo ${host.kernel} ;;\n  -m) echo ${host.arch} ;;\n  -r) echo ${host.version} ;;\nesac\n`,
    { mode: EXECUTABLE_MODE },
  );
  writeFileSync(join(bin, "sw_vers"), `#!/bin/sh\n[ "$1" = -productVersion ] && echo ${host.version}\n`, {
    mode: EXECUTABLE_MODE,
  });
  return { bin, home, root };
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[], extraPath = "") {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: join(f.root, "user"),
      HYDRA_HOME: f.home,
      NO_COLOR: "1",
      PATH: `${extraPath}${f.bin}:/usr/bin:/bin`,
    },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}${stderr}` };
}

test("driver list shows what each driver guarantees, whether this host fits it and what auto picks", async () => {
  const f = fixture(MAC);
  writeFileSync(join(f.home, "config.json"), "{ damaged");

  const { exitCode, output } = await hydra(f, ["driver", "list"]);

  expect(exitCode).toBe(SUCCESS);
  expect(output).toContain("Host macOS 27.2.1 · arm64");
  expect(output).toContain("apple-container  ✓ this host\n");
  expect(output).toContain("tart  ✓ this host\n");
  expect(output).toContain("Linux guests on macOS, a VM each · Docker · other architectures through Rosetta");
  expect(output).toContain("at most 2 macOS guests per host");
  expect(output).toContain("firecracker  ✗ firecracker runs on Linux hosts; this host runs macOS");
  expect(output).toContain("macOS guests on macOS, a host user each · no Docker");
  expect(output).toContain("auto  Linux guests: apple-container · macOS guests: tart");
});

test("driver check reports each driver for this host with fixes and fails while any is unavailable", async () => {
  const f = fixture({ ...MAC, version: "15.6" });

  const { exitCode, output } = await hydra(f, ["driver", "check"]);

  expect(exitCode).toBe(FAILURE);
  expect(output).toContain("Host macOS 15.6 · arm64");
  expect(output).toContain("✗ apple-container  unavailable");
  expect(output).toContain("error os-version: apple-container needs macOS 26 or later; this host runs 15.6");
  expect(output).toContain("Fix: Upgrade macOS to 26 or later");
  expect(output).toContain("✗ tart  unavailable");
  expect(output).toContain("error tool-missing: Could not read the version of tart: tart could not start");
  expect(output).toContain("✗ native  unavailable");
  expect(output).not.toContain("firecracker");
  expect(output).toContain("3 of 3 drivers are unavailable on this host");
});

test("driver check names a driver's host OS, an unknown driver and a host without drivers", async () => {
  const linux = fixture({ arch: "aarch64", kernel: "Linux", version: "6.8.0" });
  const other = fixture({ arch: "amd64", kernel: "FreeBSD", version: "14.1" });

  const tart = await hydra(linux, ["driver", "check", "tart"]);
  const unknown = await hydra(linux, ["driver", "check", "kvm"]);
  const none = await hydra(other, ["driver", "check"]);

  expect(tart.exitCode).toBe(FAILURE);
  expect(tart.output).toContain("Host Linux 6.8.0 · arm64 · KVM");
  expect(tart.output).toContain("error host-os: tart runs on macOS hosts; this host runs Linux");
  expect(tart.output).toContain("tart is unavailable on this host");
  expect(unknown.exitCode).toBe(FAILURE);
  expect(unknown.output).toContain('Unknown driver "kvm"');
  expect(none.exitCode).toBe(FAILURE);
  expect(none.output).toContain("Hydra has no slot driver for FreeBSD hosts");
});

test("driver check apple-container passes with the pinned tool and names a wrong or missing one", async () => {
  const f = fixture(MAC);
  const pinned = fakeContainerTool();
  const old = fakeContainerTool({ version: "1.6.1" });
  roots.push(pinned.root, old.root);

  const passing = await hydra(f, ["driver", "check", "apple-container"], `${pinned.root}:`);
  const outdated = await hydra(f, ["driver", "check", "apple-container"], `${old.root}:`);
  const missing = await hydra(f, ["driver", "check", "apple-container"]);

  expect(passing.exitCode).toBe(SUCCESS);
  expect(passing.output).toContain("✓ apple-container  available");
  expect(outdated.exitCode).toBe(FAILURE);
  expect(outdated.output).toContain("error tool-version: container is version 1.6.1; Hydra is pinned to 1.7.1");
  expect(missing.exitCode).toBe(FAILURE);
  expect(missing.output).toContain("error tool-missing:");
  expect(missing.output).toContain("Fix: Install Apple container 1.7.1 from its signed release package");
});
