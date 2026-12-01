import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BudgetCheck } from "../src/commands/host-budget/check";
import { HostBudgetError, parseHostBudget, readHostBudget } from "../src/host/budget";
import { poolClass } from "../src/host/fit";
import { budgetJson, type Json, removeRoots, tempRoot } from "./helpers/host";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const SUCCESS = 0;
const FAILURE = 1;
const roots: string[] = [];

afterEach(() => removeRoots(roots));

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

function writeJson(path: string, value: unknown, mode = 0o644): string {
  writeFileSync(path, JSON.stringify(value, null, 2));
  chmodSync(path, mode);
  return path;
}

async function hydra(root: string, argv: readonly string[]) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd: root,
    env: { ...process.env, HOME: join(root, "user"), HYDRA_HOME: join(root, "home"), NO_COLOR: "1" },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}${stderr}`, stderr, stdout };
}

function home(root: string, config: Json): void {
  const directory = join(root, "home");
  Bun.spawnSync(["mkdir", "-p", directory]);
  writeJson(join(directory, "config.json"), { profiles: {}, ...config });
}

describe("host budget", () => {
  test("fills in the defaults the daemon admits against", () => {
    const budget = parseHostBudget({
      fleets: { acme: { account: "acme-ci", ceilings: { linux: "none" }, guestRange: "10.64.0.0/18" } },
      memoryMiB: 4096,
    });

    expect(budget).toEqual({
      cpuCommitRatio: 2,
      disk: { criticalGiB: 50, lowGiB: 100, path: "/", warnGiB: 150 },
      fleets: {
        acme: {
          account: "acme-ci",
          ceilings: { linux: "none" },
          guestRange: "10.64.0.0/18",
          maxPriority: 100,
          weight: 1,
        },
      },
      freeMemoryReserveMiB: 2048,
      loadFactor: 1.25,
      macosVmCap: 2,
      memoryMiB: 4096,
      socketDir: "/var/run/hydra",
      stateDir: "/var/db/hydra",
    });
  });

  test.each([
    [{ extra: 1 }, "budget.extra is not a setting of the host budget"],
    [{ memoryMiB: 0 }, "memoryMiB must be the memory guests may commit, in whole MiB"],
    [{ macosVmCap: 3 }, "macosVmCap must be a whole number from 0 to 2, the macOS VMs a host may run at once"],
    [{ socketDir: "run" }, "socketDir must be an absolute path"],
    [{ disk: { lowGiB: 200 } }, "disk.warnGiB must be above disk.lowGiB, and disk.lowGiB above disk.criticalGiB"],
    [{ fleets: {} }, "fleets must name at least one fleet"],
    [
      { fleets: { "acme-ci": { account: "acme", ceilings: { linux: 1 } } } },
      'Fleet "acme-ci" must be lowercase letters and digits without hyphens, at most 16 characters',
    ],
    [
      {
        fleets: {
          acme: { account: "ci", ceilings: { "macos-vm": 1 } },
          zeta: { account: "ci", ceilings: { "macos-vm": 1 } },
        },
      },
      "fleets.acme and fleets.zeta share the account ci; give each its own",
    ],
    [
      { fleets: { acme: { account: "ci", ceilings: { "macos-vm": 3 } } } },
      "fleets.acme.ceilings.macos-vm must be at most macosVmCap (2)",
    ],
    [
      { fleets: { acme: { account: "ci", ceilings: { "macos-vm": "none" } } } },
      "fleets.acme.ceilings.macos-vm must be at most macosVmCap (2)",
    ],
    [
      { fleets: { acme: { account: "ci", ceilings: { gpu: 1 } } } },
      "fleets.acme.ceilings.gpu is not a setting of a fleet's ceilings",
    ],
    [{ fleets: { acme: { account: "ci", ceilings: {} } } }, "fleets.acme.ceilings must allow at least one class"],
    [
      { fleets: { acme: { account: "-x", ceilings: { linux: 1 } } } },
      "fleets.acme.account must be the user name the fleet runs as, which owns its socket",
    ],
    [
      { fleets: { acme: { account: "ci", ceilings: { linux: 1 } } } },
      "fleets.acme.guestRange is missing; expected the IPv4 block, without host bits, inside 10.0.0.0/8, 172.16.0.0/12 or 192.168.0.0/16",
    ],
    [
      { fleets: { acme: { account: "ci", ceilings: { linux: 1 }, guestRange: "100.64.0.0/18" } } },
      "fleets.acme.guestRange must be the IPv4 block",
    ],
    [
      { fleets: { acme: { account: "ci", ceilings: { "macos-vm": 1 }, guestRange: "10.64.0.1/18" } } },
      "fleets.acme.guestRange must be the IPv4 block",
    ],
    [
      {
        fleets: {
          acme: { account: "acme-ci", ceilings: { linux: 1 }, guestRange: "10.64.0.0/16" },
          zeta: { account: "zeta-ci", ceilings: { linux: 1 }, guestRange: "10.64.128.0/20" },
        },
      },
      "fleets.acme.guestRange (10.64.0.0/16) overlaps fleets.zeta.guestRange (10.64.128.0/20); give each fleet its own range",
    ],
  ] as [Json, string][])("refuses %j", (overrides, message) => {
    expect(() => parseHostBudget(budgetJson("/srv/hydra", overrides))).toThrow(message);
  });

  test("refuses a budget file that its group or other users can write", () => {
    const root = tempRoot(roots);
    const path = writeJson(join(root, "host.json"), budgetJson(root), 0o664);

    expect(() => readHostBudget(path)).toThrow(HostBudgetError);
    expect(() => readHostBudget(path)).toThrow("must not be writable by its group or by other users");
    chmodSync(path, 0o644);
    expect(readHostBudget(path).memoryMiB).toBe(16_384);
  });

  test("refuses a budget path that is not a regular file without waiting on it", () => {
    const root = tempRoot(roots);
    const path = join(root, "host.json");
    expect(Bun.spawnSync(["mkfifo", path]).exitCode).toBe(SUCCESS);

    expect(() => readHostBudget(path)).toThrow(`The host budget ${path} must be a file`);
  });

  test("maps each pool to the class it leases", () => {
    expect(poolClass({ driver: "apple-container", guestOs: "linux" })).toBe("linux");
    expect(poolClass({ driver: "tart", guestOs: "linux" })).toBe("linux");
    expect(poolClass({ driver: "tart", guestOs: "macos" })).toBe("macos-vm");
    expect(poolClass({ driver: "auto", guestOs: "macos" })).toBe("macos-vm");
    expect(poolClass({ driver: "native", guestOs: "macos" })).toBe("native");
  });

  test("host-budget print shows the budget with its defaults", async () => {
    const root = tempRoot(roots);
    const path = writeJson(join(root, "host.json"), budgetJson(root));

    const { exitCode, stdout } = await hydra(root, ["host-budget", "print", "--budget", path]);

    expect(exitCode).toBe(SUCCESS);
    expect(JSON.parse(stdout)).toMatchObject({ cpuCommitRatio: 2, fleets: { zeta: { weight: 1 } }, macosVmCap: 2 });
  });

  test("host-budget check passes pools that fit their fleet's share and warns where the host admits fewer, also in JSON", async () => {
    const root = tempRoot(roots);
    const path = writeJson(join(root, "host.json"), budgetJson(root));
    home(root, { fleet: { id: "zeta" }, pools: { linux: linuxPool({ priority: 60 }) } });

    const { exitCode, output } = await hydra(root, ["host-budget", "check", "--budget", path]);
    const json = await hydra(root, ["host-budget", "check", "--budget", path, "--json"]);

    expect(exitCode).toBe(SUCCESS);
    expect(output).toContain(`✓ ${path}`);
    expect(output).toContain(
      "acme  account acme-ci · weight 3 · highest priority 100 · linux none, macos-vm 2 · guests in 10.64.0.0/18",
    );
    expect(output).toContain("Pools of fleet zeta: 1");
    expect(output).toContain("! Pool linux runs at most 8 at once: the fleet's linux ceiling");
    expect(json.exitCode).toBe(SUCCESS);
    const check = JSON.parse(json.stdout) as BudgetCheck;
    expect(Object.keys(check).sort()).toEqual([
      "budget",
      "cores",
      "cpuLimit",
      "findings",
      "fleet",
      "ok",
      "path",
      "pools",
    ]);
    expect(check).toMatchObject({
      findings: [{ detail: "Pool linux runs at most 8 at once: the fleet's linux ceiling", level: "warning" }],
      fleet: "zeta",
      ok: true,
      path,
      pools: ["linux"],
    });
    expect(check.budget).toMatchObject({ cpuCommitRatio: 2, fleets: { zeta: { ceilings: { linux: 8 }, weight: 1 } } });
    expect(check.cores).toBeGreaterThan(0);
    expect(check.cpuLimit).toBe(check.cores * 2);
  });

  test("host-budget check of a home without a fleet checks no pools, and its JSON names no fleet", async () => {
    const root = tempRoot(roots);
    const path = writeJson(join(root, "host.json"), budgetJson(root));
    home(root, {});

    const { exitCode, output } = await hydra(root, ["host-budget", "check", "--budget", path]);
    const json = await hydra(root, ["host-budget", "check", "--budget", path, "--json"]);

    expect(exitCode).toBe(SUCCESS);
    expect(output).toContain("config.json names no fleet, so no pools were checked");
    expect(json.exitCode).toBe(SUCCESS);
    const check = JSON.parse(json.stdout) as BudgetCheck;
    expect(Object.keys(check).sort()).toEqual(["budget", "cores", "cpuLimit", "findings", "ok", "path", "pools"]);
    expect(check).toMatchObject({ findings: [], ok: true, pools: [] });
  });

  test("host-budget check fails a pool its fleet may not lease or that exceeds the whole budget, also in JSON", async () => {
    const root = tempRoot(roots);
    const path = writeJson(join(root, "host.json"), budgetJson(root));
    const native = linuxPool({ driver: "native", guestOs: "macos", labels: ["self-hosted", "macOS"] });
    const large = linuxPool({ resources: { cpus: 2, diskGiB: 30, memoryMiB: 32_768 } });
    home(root, { fleet: { id: "acme" }, pools: { large, native } });

    const { exitCode, output } = await hydra(root, ["host-budget", "check", "--budget", path]);
    const json = await hydra(root, ["host-budget", "check", "--budget", path, "--json"]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("✗ Pool large asks for 32768 MiB, above the 16384 MiB budget");
    expect(output).toContain("✗ Pool native needs native leases, which fleet acme may not take");
    expect(output).toContain("2 pools cannot run within the host budget");
    expect(json.exitCode).toBe(FAILURE);
    expect(JSON.parse(json.stdout)).toMatchObject({
      findings: [
        { detail: "Pool large asks for 32768 MiB, above the 16384 MiB budget", level: "error" },
        { detail: "Pool native needs native leases, which fleet acme may not take", level: "error" },
      ],
      fleet: "acme",
      ok: false,
      pools: ["large", "native"],
    });
    expect(json.stderr).toContain("2 pools cannot run within the host budget");
  });

  test("host-budget check names a missing or invalid budget file and how to fix it", async () => {
    const root = tempRoot(roots);
    const missing = join(root, "host.json");

    const { exitCode, output } = await hydra(root, ["host-budget", "check", "--budget", missing]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain(`The host budget ${missing} cannot be read`);
    expect(output).toContain("Fix the file, then run hydra host-budget check");
  });
});
