import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type ArgvRefusalReason,
  ArgvRefusedError,
  AUTO_DRIVER,
  checkDriver,
  containerTool,
  DEFAULT_LIMITS,
  type DestroyRefusalReason,
  DestroyRefusedError,
  DRIVER_IDS,
  type DriverChoice,
  type DriverId,
  guardArgv,
  guardedDestroy,
  type HostFacts,
  type PoolNeeds,
  type RefusalCode,
  resolveDriver,
  type SlotDriver,
  type SlotHandle,
  stdinSecret,
} from "../src/drivers";
import { DEFAULT_TART_LIMITS, tartTool } from "../src/drivers/tart";
import { fakeDriver } from "./helpers/fake-driver";

const MAC: HostFacts = {
  arch: "arm64",
  cgroupV2: false,
  kvm: "missing",
  os: "darwin",
  osName: "macOS",
  version: "27.2.1",
};
const OLD_MAC: HostFacts = { ...MAC, version: "15.6" };
const LINUX: HostFacts = {
  arch: "x86_64",
  cgroupV2: true,
  kvm: "usable",
  os: "linux",
  osName: "Linux",
  version: "6.8.0",
};
const LINUX_NO_KVM: HostFacts = { ...LINUX, kvm: "missing" };
const NEEDS: PoolNeeds = {
  allowWeakerIsolation: false,
  docker: "none",
  foreignArch: false,
  guestOs: "linux",
  guiSession: false,
  secretBearing: false,
};
const QUICK_TIMEOUT_MS = 5;
const JIT_VALUE = "eyJydW5uZXIiOiJsaW51eC0xYTJiM2MiLCJ3b3JrIjoiX3dvcmsifQ==";
const SPEC = {
  cpus: 2,
  diskGiB: 20,
  docker: false,
  foreignArch: false,
  guestOs: "linux",
  image: "runner@sha256:0000",
  memoryMiB: 4096,
  pool: "linux",
  secretBearing: false,
} as const;

type ResolutionCase = {
  choice: DriverChoice;
  expected: DriverId | readonly RefusalCode[];
  facts: HostFacts;
  name: string;
  needs?: Partial<PoolNeeds>;
};

const resolutions: ResolutionCase[] = [
  {
    choice: AUTO_DRIVER,
    expected: "apple-container",
    facts: MAC,
    name: "macOS 26 or later runs Linux guests in Apple container",
  },
  { choice: AUTO_DRIVER, expected: "tart", facts: OLD_MAC, name: "older macOS runs Linux guests in Tart" },
  {
    choice: AUTO_DRIVER,
    expected: "tart",
    facts: MAC,
    name: "a Linux pool that needs a desktop session goes to Tart",
    needs: { guiSession: true },
  },
  { choice: AUTO_DRIVER, expected: "tart", facts: MAC, name: "macOS guests go to Tart", needs: { guestOs: "macos" } },
  {
    choice: "native",
    expected: "native",
    facts: MAC,
    name: "a pool that names native gets it",
    needs: { guestOs: "macos" },
  },
  { choice: AUTO_DRIVER, expected: "firecracker", facts: LINUX, name: "Linux with KVM runs Firecracker" },
  { choice: AUTO_DRIVER, expected: "podman-gvisor", facts: LINUX_NO_KVM, name: "Linux without KVM runs podman-gvisor" },
  {
    choice: AUTO_DRIVER,
    expected: ["host", "secret-bearing"],
    facts: LINUX_NO_KVM,
    name: "a secret-bearing pool is refused on podman-gvisor",
    needs: { secretBearing: true },
  },
  {
    choice: AUTO_DRIVER,
    expected: "podman-gvisor",
    facts: LINUX_NO_KVM,
    name: "a secret-bearing pool that allows weaker isolation gets podman-gvisor",
    needs: { allowWeakerIsolation: true, secretBearing: true },
  },
  {
    choice: "native",
    expected: ["secret-bearing"],
    facts: MAC,
    name: "native refuses a secret-bearing pool even when weaker isolation is allowed",
    needs: { allowWeakerIsolation: true, guestOs: "macos", secretBearing: true },
  },
  {
    choice: "native",
    expected: ["docker"],
    facts: MAC,
    name: "a pool that needs Docker is refused on a driver without it",
    needs: { docker: "full", guestOs: "macos" },
  },
  {
    choice: "podman-gvisor",
    expected: ["docker"],
    facts: LINUX,
    name: "full Docker is refused on limited Docker",
    needs: { docker: "full" },
  },
  {
    choice: "podman-gvisor",
    expected: "podman-gvisor",
    facts: LINUX,
    name: "limited Docker is enough when the pool asks for no more",
    needs: { docker: "limited" },
  },
  {
    choice: AUTO_DRIVER,
    expected: ["host", "foreign-arch"],
    facts: LINUX_NO_KVM,
    name: "a pool that runs other architectures is refused without KVM",
    needs: { foreignArch: true },
  },
  {
    choice: AUTO_DRIVER,
    expected: ["guest-os"],
    facts: LINUX,
    name: "a Linux host refuses a macOS pool",
    needs: { guestOs: "macos" },
  },
  {
    choice: "tart",
    expected: ["host-os"],
    facts: LINUX,
    name: "a Linux host refuses Tart",
    needs: { guestOs: "macos" },
  },
  {
    choice: AUTO_DRIVER,
    expected: ["host", "host"],
    facts: { ...MAC, arch: "x86_64" },
    name: "an Intel Mac has no driver",
  },
  {
    choice: AUTO_DRIVER,
    expected: ["host-os"],
    facts: { ...LINUX, os: undefined, osName: "FreeBSD" },
    name: "an unsupported host OS has no driver",
  },
];

describe("resolveDriver", () => {
  test.each(resolutions)("$name", ({ choice, expected, facts, needs }) => {
    const resolution = resolveDriver(choice, { ...NEEDS, ...needs }, facts);

    if (typeof expected === "string") {
      expect(resolution).toMatchObject({ driver: expected, kind: "resolved" });
      return;
    }
    expect(resolution.kind).toBe("refused");
    expect(resolution.kind === "refused" ? resolution.refusals.map((refusal) => refusal.code) : []).toEqual([
      ...expected,
    ]);
  });

  test("auto records why it passed over a driver", () => {
    const resolution = resolveDriver(AUTO_DRIVER, NEEDS, OLD_MAC);

    expect(resolution).toMatchObject({ driver: "tart", kind: "resolved" });
    expect(resolution.kind === "resolved" ? resolution.passedOver : []).toEqual([
      {
        code: "host",
        detail: "apple-container needs macOS 26 or later; this host runs 15.6",
        driver: "apple-container",
      },
    ]);
  });
});

describe("checkDriver", () => {
  const platforms: { codes: string[]; driver: DriverId; facts: HostFacts; fix?: string }[] = [
    { codes: ["os-version"], driver: "apple-container", facts: OLD_MAC, fix: "Upgrade macOS to 26 or later" },
    { codes: ["os-version"], driver: "tart", facts: { ...MAC, version: undefined } },
    { codes: ["host-arch"], driver: "tart", facts: { ...MAC, arch: "x86_64" } },
    { codes: ["host-os"], driver: "firecracker", facts: MAC },
    { codes: ["kvm"], driver: "firecracker", facts: LINUX_NO_KVM },
    { codes: ["kvm"], driver: "firecracker", facts: { ...LINUX, kvm: "denied" }, fix: "kvm group" },
    { codes: ["cgroup-v2"], driver: "firecracker", facts: { ...LINUX, cgroupV2: false } },
  ];

  test.each(platforms)("$driver on an unfit host reports $codes", async ({ codes, driver, facts, fix }) => {
    const report = await checkDriver(driver, facts, {});

    expect(report.status).toBe("unavailable");
    expect(report.findings.map((finding) => finding.code)).toEqual(codes);
    if (fix) expect(report.findings[0]?.fix).toContain(fix);
  });

  test("runs the driver's own check only on a host that fits it", async () => {
    const warning = {
      code: "store",
      detail: "The store is nearly full",
      fix: "Free some space",
      level: "warning",
    } as const;
    const tart = fakeDriver({ findings: [warning], id: "tart" });

    expect(await checkDriver("tart", MAC, { tart })).toEqual({
      driver: "tart",
      findings: [warning],
      status: "available",
    });
    expect(await checkDriver("tart", { ...MAC, arch: "x86_64" }, { tart })).toMatchObject({ status: "unavailable" });
    expect(tart.calls).toEqual(["checkHost"]);
  });

  test("a driver warning about cgroup v2 stays available", async () => {
    const podman = fakeDriver({ id: "podman-gvisor" });

    const report = await checkDriver("podman-gvisor", { ...LINUX, cgroupV2: false }, { "podman-gvisor": podman });

    expect(report.status).toBe("available");
    expect(report.findings).toMatchObject([{ code: "cgroup-v2", level: "warning" }]);
  });

  test("a driver this version does not include, or whose check throws, is unavailable", async () => {
    const tart = fakeDriver({ id: "tart" });
    tart.failNext("checkHost", "the store is not writable");

    expect(await checkDriver("apple-container", MAC, {})).toMatchObject({
      findings: [{ code: "not-included", level: "error" }],
      status: "unavailable",
    });
    expect(await checkDriver("tart", MAC, { tart })).toMatchObject({
      findings: [{ code: "check-failed", detail: "The tart host check failed: the store is not writable" }],
      status: "unavailable",
    });
  });

  test("a host check that does not finish in time leaves the driver unavailable", async () => {
    const hanging: SlotDriver = {
      ...fakeDriver({ id: "tart" }),
      checkHost: () => Promise.withResolvers<never>().promise,
    };

    expect(await checkDriver("tart", MAC, { tart: hanging }, QUICK_TIMEOUT_MS)).toMatchObject({
      findings: [{ code: "check-timeout", detail: "The tart host check did not finish within 0.005 seconds" }],
      status: "unavailable",
    });
  });
});

describe("guardArgv", () => {
  const jit = stdinSecret(JIT_VALUE);
  const refused: [DriverId, string[], ArgvRefusalReason][] = [
    ["tart", ["run", "--dir", "src:/Users/acme/src", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--dir=src:/Users/acme/src", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--suspendable", "hydra-acme-macos-1a2b3c"], "suspend"],
    ["tart", ["suspend", "hydra-acme-macos-1a2b3c"], "suspend"],
    ["tart", ["run", "--disk", "/dev/disk4", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--disk=cache.img:ro", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--net-softnet-expose", "2222:22", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--nested", "hydra-acme-macos-1a2b3c"], "virtualization"],
    ["tart", ["run", "--net-softnet-allow=10.0.0.0/8", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--net-bridged=en0", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--vnc", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--vnc-experimental", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["tart", ["run", "--serial-path", "/dev/ttys004", "hydra-acme-macos-1a2b3c"], "host-share"],
    ["apple-container", ["create", "-v", "/:/host", "runner"], "host-share"],
    ["apple-container", ["create", "--volume=/:/host", "runner"], "host-share"],
    ["apple-container", ["create", "--mount", "type=bind,source=/,target=/host", "runner"], "host-share"],
    ["apple-container", ["create", "--ssh", "runner"], "host-share"],
    ["apple-container", ["create", "-p8080:80", "runner"], "host-share"],
    ["apple-container", ["create", "--publish", "127.0.0.1:8080:80", "runner"], "host-share"],
    ["apple-container", ["create", "--publish-socket", "/tmp/host.sock:/guest.sock", "runner"], "host-share"],
    ["podman-gvisor", ["run", "-itv", "/:/host", "runner"], "host-share"],
    ["podman-gvisor", ["run", "--mount=type=bind,src=/,dst=/host", "runner"], "host-share"],
    ["podman-gvisor", ["run", "--device", "/dev/kvm", "runner"], "host-share"],
    ["podman-gvisor", ["run", "-p", "8080:80", "runner"], "host-share"],
    ["podman-gvisor", ["run", "-dP", "runner"], "host-share"],
    ["podman-gvisor", ["run", "--publish-all", "runner"], "host-share"],
    ["podman-gvisor", ["container", "checkpoint", "hydra-acme-linux-1a2b3c"], "suspend"],
    ["podman-gvisor", ["--root", "/srv/acme/storage", "container", "checkpoint", "hydra-acme-linux-1a2b3c"], "suspend"],
    ...DRIVER_IDS.map((id): [DriverId, string[], ArgvRefusalReason] => [
      id,
      ["create", "--virtualization"],
      "virtualization",
    ]),
    ...DRIVER_IDS.map((id): [DriverId, string[], ArgvRefusalReason] => [
      id,
      ["exec", `--env=ACTIONS_RUNNER_INPUT_JITCONFIG=${JIT_VALUE}`],
      "jit-config",
    ]),
  ];

  test.each(refused)("%s refuses %p", (driver, args, reason) => {
    let refusal: unknown;
    try {
      guardArgv(driver, args, jit);
    } catch (error) {
      refusal = error;
    }

    expect(refusal).toBeInstanceOf(ArgvRefusedError);
    expect(refusal).toMatchObject({ driver, reason });
    expect((refusal as Error).message).not.toContain(JIT_VALUE);
  });

  const allowed: [DriverId, string[]][] = [
    ["tart", ["run", "--no-graphics", "--net-softnet-block", "10.0.0.0/8", "hydra-acme-macos-1a2b3c"]],
    [
      "apple-container",
      ["create", "--name", "hydra-acme-linux-1a2b3c", "--cap-drop", "ALL", "--tmpfs", "/run/hydra", "runner@sha256:0"],
    ],
    ["apple-container", ["exec", "-i", "hydra-acme-linux-1a2b3c", "/usr/local/bin/accept"]],
    [
      "podman-gvisor",
      ["run", "--runtime", "runsc", "--network", "pasta:--no-map-gw", "--pids-limit", "512", "-i", "runner@sha256:0"],
    ],
    ["firecracker", ["--id", "hydra-acme-linux-1a2b3c", "--uid", "1001", "--gid", "1001"]],
    ["native", ["bootstrap", "system", "/Library/LaunchDaemons/org.example.slot.plist"]],
  ];

  test.each(allowed)("%s allows %p", (driver, args) => {
    expect(guardArgv(driver, args, jit)).toEqual(args);
  });
});

describe("guardedDestroy", () => {
  const recorded = new Set(["hydra-acme-linux-1a2b3c", "hydra-acme-keep"]);
  const guard = {
    fleetPrefix: "hydra-acme",
    protectedNames: ["hydra-acme-keep"],
    recorded: (slot: SlotHandle) => recorded.has(slot.name),
  };

  test("destroys a recorded slot of this fleet", async () => {
    const driver = fakeDriver();
    const slot = await driver.create({ ...SPEC, name: "hydra-acme-linux-1a2b3c" });

    await guardedDestroy(driver, slot, guard);

    expect(driver.calls).toEqual(["create hydra-acme-linux-1a2b3c", "destroy hydra-acme-linux-1a2b3c"]);
    expect(await driver.verifyGone(slot)).toEqual({ checked: ["guest", "storage", "network"], leftovers: [] });
  });

  const refusals: { name: string; reason: DestroyRefusalReason; slot: Partial<SlotHandle> }[] = [
    { name: "another driver's slot", reason: "foreign-driver", slot: { driver: "tart" } },
    { name: "another fleet's guest", reason: "foreign-name", slot: { name: "hydra-other-linux-1a2b3c" } },
    {
      name: "a name that only starts like the prefix",
      reason: "foreign-name",
      slot: { name: "hydra-acmelinux-1a2b3c" },
    },
    { name: "the bare prefix", reason: "foreign-name", slot: { name: "hydra-acme-" } },
    { name: "a guest hydra did not create", reason: "foreign-name", slot: { name: "database" } },
    { name: "a protected name", reason: "protected", slot: { name: "hydra-acme-keep" } },
    { name: "a slot the ledger does not record", reason: "unrecorded", slot: { name: "hydra-acme-linux-4d5e6f" } },
  ];

  test.each(refusals)("refuses $name", async ({ reason, slot }) => {
    const driver = fakeDriver();
    const target: SlotHandle = { driver: "apple-container", name: "hydra-acme-linux-1a2b3c", pool: "linux", ...slot };
    await driver.create({ ...SPEC, name: target.name });

    const refusal = guardedDestroy(driver, target, guard);

    await expect(refusal).rejects.toBeInstanceOf(DestroyRefusedError);
    await expect(refusal).rejects.toMatchObject({ reason });
    expect(driver.calls).toEqual([`create ${target.name}`]);
  });

  test("refuses every slot when the fleet prefix is empty", async () => {
    const driver = fakeDriver();
    const slot = await driver.create({ ...SPEC, name: "hydra-acme-linux-1a2b3c" });

    await expect(guardedDestroy(driver, slot, { ...guard, fleetPrefix: "" })).rejects.toThrow("Invalid fleet prefix");
    expect(driver.calls).toEqual(["create hydra-acme-linux-1a2b3c"]);
  });
});

describe("stdinSecret", () => {
  test("never shows its value when printed, serialised or put in an error", () => {
    const secret = stdinSecret(JIT_VALUE);
    const renderings = [
      String(secret),
      `${secret}`,
      JSON.stringify({ jit: secret }),
      Bun.inspect(secret),
      Bun.inspect({ nested: { secret } }),
      new Error(`mint failed for ${secret}`).message,
    ];

    for (const rendering of renderings) {
      expect(rendering).toContain("[redacted]");
      expect(rendering).not.toContain(JIT_VALUE);
    }
    expect(secret.line()).toBe(`${JIT_VALUE}\n`);
  });

  test.each(["", `${JIT_VALUE}\n`, `${JIT_VALUE}\rinjected`])("refuses a value that is not one line: %p", (value) => {
    expect(() => stdinSecret(value)).toThrow("A stdin secret must be one non-empty line");
  });
});

describe("driver tools", () => {
  const EXECUTABLE = 0o755;
  const roots: string[] = [];
  const TOOLS = [
    ["container", (binary: string) => containerTool(binary, DEFAULT_LIMITS)],
    ["tart", (binary: string) => tartTool(binary, DEFAULT_TART_LIMITS, {})],
  ] as const;
  const ECHO_TOOL =
    '#!/bin/sh\nvalue=$(cat)\necho "out $value"\nfor i in $(seq 1 12); do echo "err $i$value" >&2; done\nexit 3\n';
  const STDERR_TAIL = Array.from({ length: 10 }, (_, index) => `err ${index + 3}`).join("\n");

  afterEach(() => {
    for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
  });

  test.each(TOOLS)(
    "the %s tool redacts a secret from both streams and keeps the last stderr lines",
    async (_, open) => {
      const root = mkdtempSync(join(tmpdir(), "hydra-tool-"));
      roots.push(root);
      const binary = join(root, "tool");
      writeFileSync(binary, ECHO_TOOL, { mode: EXECUTABLE });
      const tool = open(binary);

      const output = await tool.run("probe", "guest", [], { check: false, stdin: stdinSecret(JIT_VALUE) });

      expect(output).toEqual({ exitCode: 3, stderr: "[redacted]", stdout: "[redacted]" });
      await expect(tool.run("probe", "guest", [])).rejects.toThrow(
        `Could not probe guest: ${binary} exited with code 3\n${STDERR_TAIL}`,
      );
    },
  );
});
