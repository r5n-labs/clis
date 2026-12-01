import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join, resolve } from "node:path";
import { connectHost } from "../src/host/client";
import { LiveReadingError, macosLiveSource } from "../src/host/live";
import type { NetStatus } from "../src/net";
import { fakePfctl } from "./helpers/fake-pfctl";
import { budgetJson, linuxRequest, removeRoots, tempRoot } from "./helpers/host";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const EXECUTABLE_MODE = 0o755;
const SUCCESS = 0;
const FAILURE = 1;
const SOCKET_WAIT_MS = 10_000;
const POLL_MS = 50;
const PAGE_SIZE = 16_384;
const roots: string[] = [];

afterEach(() => removeRoots(roots));

type Shims = { inactive?: string; pressure?: string; sysctlExit?: number };

function shims(root: string, options: Shims = {}): string {
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  const exit = options.sysctlExit ?? 0;
  writeFileSync(
    join(bin, "sysctl"),
    `#!/bin/sh\n[ ${exit} -ne 0 ] && { echo "sysctl: denied" >&2; exit ${exit}; }\nprintf '%s\\n' ${options.pressure ?? "1"} 16 '{ 3.20 2.10 1.00 }'\n`,
    { mode: EXECUTABLE_MODE },
  );
  const inactive = options.inactive ?? "Pages inactive:                              262144.";
  writeFileSync(
    join(bin, "vm_stat"),
    `#!/bin/sh\necho 'Mach Virtual Memory Statistics: (page size of ${PAGE_SIZE} bytes)'\necho 'Pages free:                                  262144.'\necho '${inactive}'\n`,
    { mode: EXECUTABLE_MODE },
  );
  writeFileSync(join(bin, "id"), `#!/bin/sh\n[ "$1" = -u ] && echo ${process.getuid?.() ?? 0}\n`, {
    mode: EXECUTABLE_MODE,
  });
  fakePfctl(bin);
  return bin;
}

function env(root: string, bin: string): Record<string, string | undefined> {
  return {
    ...process.env,
    HOME: join(root, "user"),
    HYDRA_HOME: join(root, "home"),
    NO_COLOR: "1",
    PATH: `${bin}:/usr/bin:/bin`,
  };
}

async function run(root: string, bin: string, argv: readonly string[]) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd: root,
    env: env(root, bin),
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    proc.exited,
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}${stderr}`, stdout };
}

async function waitFor(path: string): Promise<void> {
  for (let waited = 0; waited < SOCKET_WAIT_MS; waited += POLL_MS) {
    if (existsSync(path)) return;
    await Bun.sleep(POLL_MS);
  }
  throw new Error(`${path} did not appear`);
}

describe("live readings", () => {
  test("read memory pressure, CPUs, load and free and inactive memory from fixed tools", async () => {
    const root = tempRoot(roots);
    const live = macosLiveSource(root, { env: { PATH: `${shims(root)}:/usr/bin:/bin` }, now: () => 42 });

    const reading = await live();

    expect(reading).toMatchObject({ cores: 16, freeMemoryMiB: 8192, load1: 3.2, pressure: "normal", readAt: 42 });
    expect(reading.diskFreeGiB).toBeGreaterThan(0);
  });

  test("read a warning level as warn and any unknown level as critical", async () => {
    const warn = tempRoot(roots);
    const odd = tempRoot(roots);

    expect((await macosLiveSource(warn, { env: { PATH: `${shims(warn, { pressure: "2" })}:/bin` } })()).pressure).toBe(
      "warn",
    );
    expect((await macosLiveSource(odd, { env: { PATH: `${shims(odd, { pressure: "7" })}:/bin` } })()).pressure).toBe(
      "critical",
    );
  });

  test("fail rather than guess when a tool fails or prints too little", async () => {
    const denied = tempRoot(roots);
    const short = tempRoot(roots);

    const failed = macosLiveSource(denied, { env: { PATH: `${shims(denied, { sysctlExit: 1 })}:/bin` } })();
    expect(failed).rejects.toThrow("sysctl exited with code 1: sysctl: denied");
    const partial = macosLiveSource(short, {
      env: { PATH: `${shims(short, { inactive: "Pages active: 1." })}:/bin` },
    })();
    expect(partial).rejects.toBeInstanceOf(LiveReadingError);
  });
});

describe.skipIf(process.platform !== "darwin")("host commands", () => {
  test("host serve grants leases on the fleet's socket, host status reports them, and SIGTERM stops it cleanly", async () => {
    const root = tempRoot(roots);
    const bin = shims(root);
    const budget = budgetJson(root, {
      disk: { path: root },
      fleets: {
        acme: { account: userInfo().username, ceilings: { linux: "none" }, guestRange: "10.64.0.0/18", weight: 3 },
      },
    });
    const budgetFile = join(root, "host.json");
    writeFileSync(budgetFile, JSON.stringify(budget), { mode: 0o644 });
    const socket = join(root, "run", "acme.sock");

    const serve = Bun.spawn([process.execPath, CLI_PATH, "host", "serve", "--budget", budgetFile], {
      cwd: root,
      env: env(root, bin),
      stderr: "pipe",
      stdout: "pipe",
    });
    try {
      await waitFor(socket);
      const client = await connectHost(socket);
      await client.lease(linuxRequest("linux-1a2b3c"));
      const small = { assigned: 1, ceiling: "none", class: "linux", cpus: 1, diskGiB: 1, memoryMiB: 1024 } as const;
      expect(await client.offer([{ ...small, pool: "small", priority: 50 }])).toEqual([
        { active: true, offer: 2, pool: "small" },
      ]);
      client.close();

      const { exitCode, output } = await run(root, bin, ["host", "status", "--socket", socket]);
      expect(exitCode).toBe(SUCCESS);
      expect(output).toContain(`Host daemon  ${socket}`);
      expect(output).toContain("Budget  memory 4.0 GiB of 16.0 GiB · vCPU 2 of 32 · macOS VMs 0 of 2");
      expect(output).toContain("normal memory pressure · 8.0 GiB free and inactive · load 3.20 on 16 cores");
      expect(output).toContain("Fleet  acme · weight 3 · highest priority 100 · ceilings linux none");
      expect(output).toContain("linux-1a2b3c  linux · linux · 2 vCPU · 4.0 GiB · 30 GiB disk");
      expect(output).toContain("Offers (1)");
      expect(output).toContain("small  2 more · shares the headroom");

      const json = await run(root, bin, ["host", "status", "--socket", socket, "--json"]);
      expect(JSON.parse(json.stdout)).toMatchObject({ committed: { leases: 1 }, fleet: { id: "acme" } });

      const verify = await run(root, bin, ["net", "verify", "--socket", socket]);
      expect(verify.exitCode).toBe(SUCCESS);
      expect(verify.output).toContain("pf anchor  com.apple/hydra · holds · enable reference held");
      const verifyJson = await run(root, bin, ["net", "verify", "--socket", socket, "--json"]);
      expect(verifyJson.exitCode).toBe(SUCCESS);
      const net = JSON.parse(verifyJson.stdout) as NetStatus;
      expect(Object.keys(net).sort()).toEqual([
        "anchor",
        "bridges",
        "checkedAt",
        "enforced",
        "findings",
        "lastDrift",
        "loadedAt",
        "reference",
        "state",
      ]);
      expect(net).toMatchObject({ anchor: "com.apple/hydra", enforced: true, reference: true, state: "ok" });

      const print = await run(root, bin, ["net", "print", "--budget", budgetFile]);
      expect(print.exitCode).toBe(SUCCESS);
      expect(print.stdout).toStartWith("table <hydra_guests> const { 10.64.0.0/18 }\n");
    } finally {
      serve.kill("SIGTERM");
    }
    expect(await serve.exited).toBe(SUCCESS);
    const served = await new Response(serve.stdout).text();
    expect(served).toContain("loaded the pf anchor com.apple/hydra: first load since the daemon started");
    expect(served).toContain("granted acme/linux-1a2b3c (linux, linux, 2 vCPU, 4.0 GiB, 30 GiB disk)");
    expect(existsSync(socket)).toBe(false);
  });

  test("host status says how to reach a daemon that does not answer", async () => {
    const root = tempRoot(roots);
    const bin = shims(root);
    mkdirSync(join(root, "home"), { recursive: true });
    writeFileSync(join(root, "home", "config.json"), JSON.stringify({ fleet: { id: "acme" }, profiles: {} }));

    const { exitCode, output } = await run(root, bin, ["host", "status"]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("Cannot reach the host daemon on /var/run/hydra/acme.sock");
    expect(output).toContain("Start the host daemon with hydra host serve, or pass --socket");
  });

  test("host serve refuses fleet accounts that share a user id, and an account id prints no user id for", async () => {
    const root = tempRoot(roots);
    const bin = shims(root);
    const budgetFile = join(root, "host.json");
    writeFileSync(budgetFile, JSON.stringify(budgetJson(root, { disk: { path: root } })), { mode: 0o644 });

    const shared = await run(root, bin, ["host", "serve", "--budget", budgetFile]);
    expect(shared.exitCode).toBe(FAILURE);
    expect(shared.output).toContain(`The accounts acme-ci and zeta-ci share the user id ${process.getuid?.()}`);
    expect(shared.output).toContain("Give each fleet an account with its own user id");

    writeFileSync(join(bin, "id"), "#!/bin/sh\nexit 0\n", { mode: EXECUTABLE_MODE });
    const silent = await run(root, bin, ["host", "serve", "--budget", budgetFile]);
    expect(silent.exitCode).toBe(FAILURE);
    expect(silent.output).toContain("The account acme-ci has no user id (id printed no user id)");
    expect(existsSync(join(root, "run", "acme.sock"))).toBe(false);
  });

  test("host serve refuses a budget that names an account without a user id", async () => {
    const root = tempRoot(roots);
    const bin = join(root, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "id"), "#!/bin/sh\necho 'id: nobody-here: no such user' >&2\nexit 1\n", {
      mode: EXECUTABLE_MODE,
    });
    for (const tool of ["sysctl", "vm_stat"]) {
      writeFileSync(join(bin, tool), `#!/bin/sh\nexec ${join(shims(join(root, "real")), tool)} "$@"\n`, {
        mode: EXECUTABLE_MODE,
      });
    }
    const budgetFile = join(root, "host.json");
    writeFileSync(budgetFile, JSON.stringify(budgetJson(root, { disk: { path: root } })), { mode: 0o644 });

    const { exitCode, output } = await run(root, bin, ["host", "serve", "--budget", budgetFile]);

    expect(exitCode).toBe(FAILURE);
    expect(output).toContain("The account acme-ci has no user id (id: nobody-here: no such user)");
    expect(output).toContain("Create the fleet's account, or correct its account in the host budget");
  });
});
