import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadConfig } from "../src/config/load";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const SUCCESS = 0;
const FAILURE = 1;
const PRINTED_JSON = /^\{\n[\s\S]*?\n\}$/m;
const ARCH_LABELS: Record<string, string> = { arm64: "ARM64", x64: "X64" };
const roots: string[] = [];

type Json = Record<string, unknown>;

type RefusedPools = [string, Record<string, Json>, string];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

const linuxPool = (overrides: Json = {}): Json => ({
  ceiling: "none",
  demand: "scaleset",
  driver: "apple-container",
  guestOs: "linux",
  labels: ["self-hosted", "Linux", "ARM64", "acme-linux"],
  resources: { cpus: 2, diskGiB: 30, memoryMiB: 3072 },
  runnerGroup: "ci",
  url: "https://github.com/acme",
  ...overrides,
});

const macosPool = (overrides: Json = {}): Json => ({
  ceiling: 2,
  demand: "poll",
  driver: "tart",
  guestOs: "macos",
  labels: ["self-hosted", "macOS", "ARM64", "acme-release"],
  maxJobMinutes: 150,
  priority: 100,
  resources: { cpus: 8, diskGiB: 60, memoryMiB: 10_240 },
  runnerGroup: "release",
  secretBearing: true,
  url: "https://github.com/acme",
  ...overrides,
});

function home(config: Json): string {
  const root = mkdtempSync(join(tmpdir(), "hydra-pools-"));
  roots.push(root);
  writeFileSync(join(root, "config.json"), JSON.stringify(config, null, 2));
  return root;
}

function load(config: Json) {
  return loadConfig(home({ profiles: {}, ...config }));
}

function loadPools(pools: Record<string, Json>) {
  return load({ fleet: { id: "acme" }, pools });
}

describe("v2 pools in config.json", () => {
  test("load with their driver, demand source, ceiling and needs as written", () => {
    const pools = {
      docker: linuxPool({
        docker: "full",
        driver: "auto",
        foreignArch: true,
        labels: ["self-hosted", "Linux", "acme-docker"],
        url: "https://github.com/acme/app",
        runnerGroup: undefined,
      }),
      native: macosPool({ ceiling: 14, driver: "native", secretBearing: false }),
      release: macosPool(),
      sandbox: linuxPool({
        allowWeakerIsolation: true,
        driver: "podman-gvisor",
        docker: "limited",
        secretBearing: true,
      }),
    };

    const config = loadPools(pools);

    expect(config.failure).toBeUndefined();
    expect(config.get("fleet")).toEqual({ id: "acme" });
    expect(config.get("pools")).toEqual(JSON.parse(JSON.stringify(pools)));
  });

  test.each<RefusedPools>([
    ["an unknown pool setting", { linux: linuxPool({ warm: 1 }) }, "pools.linux.warm is not a setting of a pool"],
    [
      "an unknown resource",
      { linux: linuxPool({ resources: { cpus: 2, diskGiB: 30, gpus: 1, memoryMiB: 3072 } }) },
      "pools.linux.resources.gpus is not a setting of pool resources",
    ],
    ["a pool name with capitals", { Linux: linuxPool() }, 'Pool name "Linux" must be lowercase letters and digits'],
    [
      "an organisation pool without a runner group",
      { linux: linuxPool({ runnerGroup: undefined }) },
      "pools.linux.runnerGroup is missing",
    ],
    [
      "a repository pool with a runner group",
      { linux: linuxPool({ url: "https://github.com/acme/app" }) },
      "pools.linux.runnerGroup does not apply: repository runners belong to no runner group",
    ],
    ...[
      "http://github.com/acme",
      "https://ci:secret@github.com/acme",
      "https://github.com:8443/acme",
      "https://www.github.com/acme",
      "https://github.example.com/acme",
      "https://github.com/acme/",
      "https://github.com/acme/app.git",
      "https://github.com/acme?tab=repositories",
      "https://github.com/ac%20me",
    ].map(
      (url): RefusedPools => [
        `the URL ${url}`,
        { linux: linuxPool({ url }) },
        "pools.linux.url must be https://github.com/<org> or https://github.com/<owner>/<repo>, with nothing else",
      ],
    ),
    [
      "an unknown demand source",
      { linux: linuxPool({ demand: "webhook" }) },
      "pools.linux.demand must be scaleset or poll",
    ],
    [
      "a ceiling of zero",
      { linux: linuxPool({ ceiling: 0 }) },
      'pools.linux.ceiling must be a positive whole number or "none"',
    ],
    ["no labels", { linux: linuxPool({ labels: [] }) }, "pools.linux.labels must name at least one label"],
    [
      "a label with a comma",
      { linux: linuxPool({ labels: ["self-hosted,Linux"] }) },
      "pools.linux.labels must be a list of labels without commas, control characters or surrounding spaces",
    ],
    [
      "a label with a control character",
      { linux: linuxPool({ labels: ["self-hosted", "acme\u0007linux"] }) },
      "pools.linux.labels must be a list of labels without commas, control characters or surrounding spaces",
    ],
    [
      "a runner group with a control character",
      { linux: linuxPool({ runnerGroup: "ci\u001b[2J" }) },
      "pools.linux.runnerGroup must be the name of the organisation's runner group",
    ],
    [
      "an unknown driver",
      { linux: linuxPool({ driver: "docker" }) },
      "pools.linux.driver must be one of auto, apple-container, tart",
    ],
    [
      "a pool name longer than 24 characters",
      { "linux-builds-for-every-repo": linuxPool() },
      'Pool name "linux-builds-for-every-repo" must be lowercase letters and digits',
    ],
    [
      "a label repeated in another case",
      { linux: linuxPool({ labels: ["self-hosted", "Linux", "linux"] }) },
      'pools.linux.labels lists "linux" twice',
    ],
    ["no resources", { linux: linuxPool({ resources: undefined }) }, "pools.linux.resources is missing"],
    [
      "a job limit beyond five days",
      { linux: linuxPool({ maxJobMinutes: 7201 }) },
      "pools.linux.maxJobMinutes must be whole minutes from 1 to 7200",
    ],
    ["a priority above 100", { linux: linuxPool({ priority: 101 }) }, "pools.linux.priority must be a whole number"],
  ])("refuse %s", (_case, pools, message) => {
    expect(loadPools(pools).failure?.message).toContain(message);
  });

  test.each([
    [
      "a secret-bearing pool on the native driver",
      macosPool({ ceiling: 4, driver: "native" }),
      "native runs jobs as a host user and never serves a secret-bearing pool",
    ],
    [
      "macOS guests on a Linux-only driver",
      macosPool({ driver: "apple-container" }),
      "apple-container runs no macOS guests",
    ],
    [
      "full Docker on a driver with limited Docker",
      linuxPool({ docker: "full", driver: "podman-gvisor" }),
      "podman-gvisor offers only limited Docker",
    ],
    [
      "a secret-bearing pool on a user-space kernel without the override",
      linuxPool({ driver: "podman-gvisor", secretBearing: true }),
      "a secret-bearing pool must allow weaker isolation to use it",
    ],
    [
      "the weaker-isolation override on a pool without secrets",
      linuxPool({ allowWeakerIsolation: true, driver: "podman-gvisor" }),
      "pools.pool.allowWeakerIsolation applies only to a secret-bearing pool",
    ],
    [
      "more macOS VMs than a host may run",
      macosPool({ ceiling: 3 }),
      "pools.pool.ceiling must be at most 2: tart runs at most 2 macOS guests per host",
    ],
    [
      "no ceiling for macOS guests that auto puts in VMs",
      macosPool({ ceiling: "none", driver: "auto" }),
      "pools.pool.ceiling must be at most 2: auto picks tart for macOS guests, and tart runs at most 2",
    ],
  ])("refuse %s", (_case, pool, message) => {
    expect(loadPools({ pool }).failure?.message).toContain(message);
  });

  test("need a fleet with a short lowercase id", () => {
    expect(load({ pools: { linux: linuxPool() } }).failure?.message).toContain("pools need a fleet: add fleet.id");
    expect(load({ fleet: { id: "Acme" } }).failure?.message).toContain("fleet.id must be lowercase letters and digits");
    expect(load({ fleet: { id: "acmebuildfleet01x" } }).failure?.message).toContain("at most 16 characters");
    expect(load({ fleet: { id: "acme-ci" } }).failure?.message).toContain(
      "fleet.id must be lowercase letters and digits without hyphens",
    );
    expect(load({ fleet: { id: "acme", name: "x" } }).failure?.message).toContain(
      "fleet.name is not a setting of the fleet",
    );
  });

  test("take the fleet's guest networks and public DNS servers", () => {
    const networks = { range: "10.20.0.0/22", subnetPrefix: 24 };
    expect(load({ fleet: { dns: ["1.1.1.1"], id: "acme", networks } }).failure).toBeUndefined();
    expect(
      load({ fleet: { id: "acme", networks: { range: "203.0.113.0/24", subnetPrefix: 26 } } }).failure?.message,
    ).toContain("fleet.networks: The network range 203.0.113.0/24 must lie inside");
    expect(load({ fleet: { id: "acme", networks: { range: "10.20.0.0/22" } } }).failure?.message).toContain(
      "fleet.networks.subnetPrefix is missing",
    );
    expect(load({ fleet: { dns: ["192.168.1.1"], id: "acme" } }).failure?.message).toContain(
      "fleet.dns must be a list of public IPv4 addresses",
    );
    expect(load({ fleet: { dns: [], id: "acme" } }).failure?.message).toContain(
      "fleet.dns must name at least one server",
    );
  });
});

describe("hydra migrate", () => {
  const profiles = {
    "Mac Builds": {
      directory: "/srv/hydra/runners",
      labels: "macOS, build",
      name: "runner",
      numberOfMachines: 4,
      os: "osx",
      overwrite: false,
      provider: "github",
      run: false,
      url: "http://github.com/acme/",
    },
    linux: {
      directory: "/srv/hydra/linux",
      name: "lx",
      numberOfMachines: 3,
      os: "linux",
      overwrite: false,
      provider: "github",
      run: false,
      runnerGroup: "ci",
      url: "https://github.com/acme/app.git",
    },
    windows: {
      directory: "/srv/hydra/windows",
      name: "win",
      numberOfMachines: 1,
      os: "windows",
      overwrite: false,
      provider: "github",
      run: false,
      url: "https://github.com/acme",
    },
    odd: {
      directory: "/srv/hydra/odd",
      name: "odd",
      numberOfMachines: 1,
      os: "linux",
      overwrite: false,
      provider: "github",
      run: false,
      url: "https://github.com/ac me",
    },
    lab: {
      directory: "/srv/hydra/lab",
      name: "lab",
      numberOfMachines: 1,
      os: "linux",
      overwrite: false,
      provider: "gitlab",
      run: false,
      url: "https://gitlab.com/acme",
    },
  };

  async function hydra(directory: string, argv: readonly string[]) {
    const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
      cwd: directory,
      env: { ...process.env, HOME: directory, HYDRA_HOME: directory, NO_COLOR: "1" },
      stderr: "pipe",
      stdout: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([
      proc.exited,
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    return { exitCode, stdout, output: `${stdout}${stderr}` };
  }

  test("--dry-run prints loadable v2 pools for the GitHub profiles, says why it skips others and writes nothing", async () => {
    const directory = home({ fleet: { id: "acme" }, pools: { linux: linuxPool() }, profiles });
    const before = readFileSync(join(directory, "config.json"), "utf-8");

    const { exitCode, output, stdout } = await hydra(directory, ["migrate", "--dry-run"]);

    expect(exitCode).toBe(SUCCESS);
    expect(readFileSync(join(directory, "config.json"), "utf-8")).toBe(before);
    const printed = JSON.parse(stdout.match(PRINTED_JSON)?.[0] ?? "") as { pools: Record<string, Json> };
    const arch = ARCH_LABELS[process.arch];
    expect(printed.pools).toEqual({
      "linux-2": {
        ceiling: 3,
        demand: "scaleset",
        driver: "auto",
        guestOs: "linux",
        labels: ["self-hosted", "Linux", ...(arch ? [arch] : [])],
        resources: { cpus: 2, diskGiB: 30, memoryMiB: 4096 },
        secretBearing: true,
        url: "https://github.com/acme/app",
      },
      "mac-builds": {
        ceiling: 2,
        demand: "poll",
        driver: "auto",
        guestOs: "macos",
        labels: ["self-hosted", "macOS", ...(arch ? [arch] : []), "build"],
        resources: { cpus: 4, diskGiB: 60, memoryMiB: 8192 },
        runnerGroup: "Default",
        secretBearing: true,
        url: "https://github.com/acme",
      },
    });
    expect(output).toContain("ceiling 2, not 4: tart runs at most 2 macOS guests per host");
    expect(output).toContain("runnerGroup dropped: repository runners belong to no group");
    expect(output).toContain("windows skipped: no slot driver runs Windows guests");
    expect(output).toContain("lab skipped: pools serve GitHub only, and this profile uses gitlab");
    expect(output).toContain("odd skipped: its pool would be refused: pools.odd.url must be https://github.com/<org>");
    expect(output).toContain("Nothing was written.");
    expect(loadPools({ linux: linuxPool(), ...printed.pools }).failure).toBeUndefined();
  });

  test("without --dry-run it refuses and writes nothing", async () => {
    const directory = home({ profiles });
    const before = readFileSync(join(directory, "config.json"), "utf-8");

    const { exitCode, output } = await hydra(directory, ["migrate"]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("hydra migrate needs --dry-run");
    expect(readFileSync(join(directory, "config.json"), "utf-8")).toBe(before);
  });
});
