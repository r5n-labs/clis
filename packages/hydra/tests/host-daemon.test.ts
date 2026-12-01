import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { join } from "node:path";
import { HostClientError } from "../src/host/client";
import { distinctAccountUids, HostDaemonError, startHostDaemon } from "../src/host/daemon";
import { LeaseFileError, leaseFilePath } from "../src/host/leases";
import { MAX_LINE_BYTES } from "../src/host/protocol";
import { type HostFirewall, type NetStatus, offNetStatus } from "../src/net/pf-firewall";
import {
  budgetFor,
  CALM,
  type HostFixture,
  linuxRequest,
  macosRequest,
  removeRoots,
  settled,
  startFixture,
  tempRoot,
} from "./helpers/host";

const PRIVATE_MODE = 0o600;
const MODE_BITS = 0o777;
const roots: string[] = [];
const fixtures: HostFixture[] = [];

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) await fixture.daemon.stop();
  removeRoots(roots);
});

async function fixture(overrides: Record<string, unknown> = {}, root = tempRoot(roots)) {
  const started = await startFixture(budgetFor(root, overrides));
  fixtures.push(started);
  return started;
}

function recorded(root: string) {
  return JSON.parse(readFileSync(leaseFilePath(join(root, "state")), "utf-8")) as { leases: { slot: string }[] };
}

describe("host daemon", () => {
  test("grants a lease on the fleet's own socket and records it in a private lease file first", async () => {
    const root = tempRoot(roots);
    const host = await fixture({}, root);
    const acme = await host.connect("acme");

    const lease = await acme.lease(linuxRequest("linux-1a2b3c"));

    expect(lease).toMatchObject({ fleet: "acme", origin: "granted", pool: "linux", slot: "linux-1a2b3c" });
    expect(recorded(root).leases.map((entry) => entry.slot)).toEqual(["linux-1a2b3c"]);
    expect(statSync(leaseFilePath(join(root, "state"))).mode & MODE_BITS).toBe(PRIVATE_MODE);
    expect(statSync(host.daemon.socketPath("acme")).mode & MODE_BITS).toBe(PRIVATE_MODE);
    expect(await acme.lease(linuxRequest("linux-1a2b3c"))).toEqual(lease);
  });

  test("keeps a request beyond the fleet's ceiling waiting until the fleet releases a slot", async () => {
    const host = await fixture({ fleets: { acme: { account: "acme-ci", ceilings: { "macos-vm": 1 } } } });
    const acme = await host.connect("acme");
    await acme.lease(macosRequest("vm-1"));

    const second = acme.lease(macosRequest("vm-2"));
    expect(await settled(second)).toBe("pending");
    const status = await acme.status();
    expect(status.waiting).toEqual([
      expect.objectContaining({ hold: "the fleet holds its macos-vm ceiling of 1", slot: "vm-2" }),
    ]);

    expect(await acme.release("vm-1")).toEqual({ released: true, withdrawn: false });
    expect(await second).toMatchObject({ slot: "vm-2" });
    expect(host.daemon.leases().map((lease) => lease.slot)).toEqual(["vm-2"]);
  });

  test("admits no linux guest while the pf anchor does not hold, and admits it once it holds", async () => {
    const net: { current: NetStatus } = {
      current: {
        ...offNetStatus("unused"),
        findings: [{ code: "anchor-point", detail: "no anchor point", fix: "restore it", level: "error" }],
        state: "failing",
      },
    };
    const firewall: HostFirewall = { check: async () => net.current, status: () => net.current };
    const host = await startFixture(budgetFor(tempRoot(roots)), CALM, firewall);
    fixtures.push(host);
    const acme = await host.connect("acme");

    const linux = acme.lease(linuxRequest("linux-1"));
    expect(await settled(linux)).toBe("pending");
    expect(await acme.lease(macosRequest("vm-1"))).toMatchObject({ slot: "vm-1" });
    expect((await acme.status()).waiting).toEqual([
      expect.objectContaining({ hold: "the pf anchor com.apple/hydra to hold (no anchor point)", slot: "linux-1" }),
    ]);
    expect(await acme.netStatus()).toEqual(net.current);
    expect(host.lines.some((line) => line.endsWith("does not hold; no linux guest is admitted"))).toBe(true);

    net.current = { ...net.current, enforced: true, findings: [], state: "ok" };
    expect(await linux).toMatchObject({ slot: "linux-1" });
  });

  test("answers net.status as off when it loads no pf anchor", async () => {
    const host = await fixture();
    const acme = await host.connect("acme");

    expect(await acme.netStatus()).toMatchObject({ enforced: false, reference: false, state: "off" });
    expect(await acme.lease(linuxRequest("linux-1"))).toMatchObject({ slot: "linux-1" });
  });

  test("survives a restart with every recorded lease and never grants beyond what they leave", async () => {
    const root = tempRoot(roots);
    const first = await startFixture(budgetFor(root));
    const acme = await first.connect("acme");
    await acme.lease(linuxRequest("linux-1", { memoryMiB: 8192 }));
    await acme.lease(linuxRequest("linux-2", { memoryMiB: 6144 }));
    await first.daemon.stop();

    const second = await fixture({}, root);
    const again = await second.connect("acme");
    const third = again.lease(linuxRequest("linux-3", { memoryMiB: 4096 }));

    expect(await settled(third)).toBe("pending");
    expect(second.daemon.leases().map((lease) => lease.slot)).toEqual(["linux-1", "linux-2"]);
    const status = await again.status();
    expect(status.committed).toMatchObject({ leases: 2, memoryMiB: 14_336 });
    expect(status.fleet.reported).toBe(false);
    expect(status.waiting[0]?.hold).toBe("committed memory 14.0 GiB of 16.0 GiB");
    expect(await again.release("linux-1")).toEqual({ released: true, withdrawn: false });
    expect(await third).toMatchObject({ slot: "linux-3" });
  });

  test("takes a fleet's report: adopts slots it lists without a lease and names leases it no longer lists", async () => {
    const root = tempRoot(roots);
    const host = await fixture({}, root);
    const acme = await host.connect("acme");
    await acme.lease(linuxRequest("linux-1"));
    await acme.lease(linuxRequest("linux-2"));

    const reply = await acme.report([linuxRequest("linux-2"), linuxRequest("linux-9")]);

    expect(reply).toEqual({ adopted: ["linux-9"], unlisted: ["linux-1"] });
    expect(host.daemon.leases().map((lease) => [lease.slot, lease.origin])).toEqual([
      ["linux-1", "granted"],
      ["linux-2", "granted"],
      ["linux-9", "adopted"],
    ]);
    expect(recorded(root).leases).toHaveLength(3);
    expect((await acme.status()).fleet.reported).toBe(true);
  });

  test("never lets one fleet's socket release or see another fleet's leases", async () => {
    const host = await fixture();
    const acme = await host.connect("acme");
    const zeta = await host.connect("zeta");
    await acme.lease(linuxRequest("linux-1"));

    expect(await zeta.release("linux-1")).toEqual({ released: false, withdrawn: false });
    expect(host.daemon.leases().map((lease) => lease.slot)).toEqual(["linux-1"]);
    const status = await zeta.status();
    expect(status.leases).toEqual([]);
    expect(status.others).toEqual({ cpus: 2, leases: 1, macosVms: 0, memoryMiB: 4096 });
    expect(JSON.stringify(status)).not.toContain("acme");
  });

  test("refuses at once a class the fleet may not lease, and withdraws waiting requests when asked or on close", async () => {
    const host = await fixture({ memoryMiB: 8192 });
    const zeta = await host.connect("zeta");
    const refused = await zeta.lease({ ...linuxRequest("n-1"), class: "native" }).catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(HostClientError);
    expect(refused).toMatchObject({
      code: "refused",
      message: "the host budget lets fleet zeta lease no native guests",
    });

    await zeta.lease(linuxRequest("linux-1", { memoryMiB: 8192 }));
    const waiting = zeta.lease(linuxRequest("linux-2")).catch((error: unknown) => error);
    expect(await settled(waiting)).toBe("pending");
    expect(await zeta.release("linux-2")).toEqual({ released: false, withdrawn: true });
    expect(await waiting).toMatchObject({ code: "withdrawn" });

    const other = await host.connect("zeta");
    const abandoned = other.lease(linuxRequest("linux-3")).catch(() => "closed");
    expect(await settled(abandoned)).toBe("pending");
    other.close();
    expect(await abandoned).toBe("closed");
    await Bun.sleep(50);
    expect((await zeta.status()).waiting).toEqual([]);
  });

  test("answers a malformed line with an error naming what is wrong", async () => {
    const host = await fixture();
    const replies = await rawLines(host.daemon.socketPath("acme"), [
      "not json",
      JSON.stringify({ id: 7, op: "grant" }),
      JSON.stringify({ ...linuxRequest("Bad Slot"), id: 8, op: "lease" }),
      JSON.stringify({ id: 9, op: "status", extra: true }),
    ]);

    expect(replies).toEqual([
      { error: { code: "invalid", message: "a request must be one JSON object per line" }, id: null, ok: false },
      {
        error: { code: "invalid", message: "op must be one of lease, net.status, offer, release, report, status" },
        id: 7,
        ok: false,
      },
      { error: { code: "invalid", message: "the lease request is invalid" }, id: 8, ok: false },
      {
        error: { code: "invalid", message: "the request.extra is not a setting of a status request" },
        id: 9,
        ok: false,
      },
    ]);
  });

  test("closes a connection whose line passes the size cap and acts on nothing it sends after it", async () => {
    const host = await fixture();
    const oversized = JSON.stringify({ id: 1, op: "status", pad: "x".repeat(MAX_LINE_BYTES) });
    const lease = JSON.stringify({ ...linuxRequest("linux-1"), id: 2, op: "lease" });

    const replies = await untilClosed(host.daemon.socketPath("acme"), `${oversized}\n${lease}\n`);

    expect(replies).toEqual([
      {
        error: { code: "invalid", message: `a request line may hold at most ${MAX_LINE_BYTES} bytes` },
        id: null,
        ok: false,
      },
    ]);
    await Bun.sleep(100);
    expect(host.daemon.leases()).toEqual([]);
  });

  test("refuses fleet accounts that are root or that share a user id with another fleet's account", async () => {
    const uids: Record<string, number> = { "acme-ci": 501, "beta-ci": 0, "zeta-ci": 501 };
    const uidOf = distinctAccountUids(async (account) => uids[account] as number);

    expect(await uidOf("acme-ci")).toBe(501);
    expect(await uidOf("acme-ci")).toBe(501);
    expect(await uidOf("zeta-ci").catch((error: unknown) => error)).toMatchObject({
      message: "The accounts acme-ci and zeta-ci share the user id 501, so each could use the other's socket",
    });
    expect(await uidOf("beta-ci").catch((error: unknown) => error)).toMatchObject({
      message: "The account beta-ci is root",
    });
  });

  test("refuses to start from an unreadable lease file or one that names fleets the budget lost", async () => {
    const root = tempRoot(roots);
    const budget = budgetFor(root);
    const options = {
      budget,
      live: async () => CALM,
      log: () => undefined,
      uidOf: async () => process.getuid?.() ?? 0,
    };
    mkdirSync(join(root, "state"), { mode: 0o700 });
    const file = leaseFilePath(join(root, "state"));

    writeFileSync(file, "{ torn", { mode: PRIVATE_MODE });
    expect(await startHostDaemon(options).catch((error: unknown) => error)).toBeInstanceOf(LeaseFileError);

    const lease = { ...linuxRequest("linux-1"), fleet: "gone", grantedAt: new Date().toISOString(), origin: "granted" };
    writeFileSync(file, JSON.stringify({ leases: [lease], version: 1 }), { mode: PRIVATE_MODE });
    const error = await startHostDaemon(options).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(HostDaemonError);
    expect((error as Error).message).toContain("holds leases of fleets the host budget does not list: gone");
  });
});

function rawLines(path: string, lines: readonly string[]): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const socket = createConnection(path);
    const replies: unknown[] = [];
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(lines.map((line) => `${line}\n`).join("")));
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      const parts = buffer.split("\n");
      buffer = parts.pop() ?? "";
      replies.push(...parts.map((part) => JSON.parse(part)));
      if (replies.length < lines.length) return;
      socket.end();
      resolve(replies);
    });
    socket.on("error", reject);
  });
}

function untilClosed(path: string, payload: string): Promise<unknown[]> {
  return new Promise((resolve) => {
    const socket = createConnection(path);
    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(payload));
    socket.on("data", (chunk: string) => {
      buffer += chunk;
    });
    socket.on("error", () => undefined);
    socket.on("close", () =>
      resolve(
        buffer
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line)),
      ),
    );
  });
}
