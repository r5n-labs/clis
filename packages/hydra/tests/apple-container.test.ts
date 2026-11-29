import { afterEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import {
  type AppleContainerError,
  type AppleContainerFailure,
  type AppleContainerLimits,
  appleContainerDriver,
  planNetworks,
  type SlotSpec,
  stdinSecret,
} from "../src/drivers";
import { type FakeContainerState, fakeContainerTool } from "./helpers/fake-container";

const FLEET = "acme";
const NETWORK_COUNT = 4;
const RANGE = { range: "10.20.0.0/22", subnetPrefix: 24 };
const DIGEST = `sha256:${"cd34".repeat(16)}`;
const IMAGE = `localhost/hydra/runner-linux@${DIGEST}`;
const JIT_VALUE = "eyJydW5uZXIiOiJsaW51eC0xYTJiM2MiLCJ3b3JrIjoiX3dvcmsifQ==";
const FAST: Partial<AppleContainerLimits> = { pollMs: 10, readyMs: 2000, runnerMs: 2000 };
const HANG_LIMITS: Partial<AppleContainerLimits> = { ...FAST, callMs: 1500 };
const SPEC: SlotSpec = {
  cpus: 2,
  diskGiB: 30,
  docker: false,
  foreignArch: false,
  guestOs: "linux",
  image: IMAGE,
  memoryMiB: 3072,
  name: "hydra-acme-linux-1a2b3c",
  pool: "linux",
  secretBearing: false,
};
const SHARE_FLAGS = ["-v", "--volume", "--mount", "--ssh", "-p", "--publish", "--publish-socket", "--virtualization"];
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function setup(state: Partial<FakeContainerState> = {}, limits = FAST) {
  const tool = fakeContainerTool(state);
  roots.push(tool.root);
  const driver = appleContainerDriver({ binary: tool.binary, fleet: { id: FLEET, networks: RANGE }, limits });
  return { driver, tool };
}

async function prepared(state: Partial<FakeContainerState> = {}, limits = FAST) {
  const context = setup(state, limits);
  await context.driver.networks().prepare();
  return context;
}

async function failure(promise: Promise<unknown>): Promise<AppleContainerError> {
  try {
    await promise;
  } catch (error) {
    return error as AppleContainerError;
  }
  throw new Error("expected a failure");
}

function stranger(id: string, network: string) {
  return {
    id,
    labels: {},
    logs: "",
    mounts: [],
    networks: [network],
    processes: [],
    ready: false,
    started: false,
    state: "stopped" as const,
  };
}

describe("network pool", () => {
  test("splits the fleet's range into named subnets and refuses ranges that do not fit the rules", () => {
    expect(planNetworks(FLEET, RANGE)).toEqual([
      { name: "hydra-acme-net-1", subnet: "10.20.0.0/24" },
      { name: "hydra-acme-net-2", subnet: "10.20.1.0/24" },
      { name: "hydra-acme-net-3", subnet: "10.20.2.0/24" },
      { name: "hydra-acme-net-4", subnet: "10.20.3.0/24" },
    ]);
    for (const [range, subnetPrefix, message] of [
      ["10.20.0.1/22", 24, "without host bits"],
      ["203.0.113.0/24", 26, "must lie inside"],
      ["10.0.0.0/8", 24, "at most 256"],
      ["10.20.0.0/24", 22, "does not fit"],
      ["10.20.0.0/24", 30, "from 16 to 28"],
    ] as const) {
      expect(() => planNetworks(FLEET, { range, subnetPrefix })).toThrow(message);
    }
  });

  test("prepare creates missing networks once and leaves mismatched, overlapping and unplanned ones alone", async () => {
    const { driver, tool } = setup({
      networks: [
        { labels: {}, name: "hydra-acme-net-2", subnet: "10.30.0.0/24" },
        { labels: {}, name: "default", subnet: "10.20.2.0/23" },
        { labels: {}, name: "hydra-acme-net-9", subnet: "10.40.0.0/24" },
      ],
    });

    const report = await driver.networks().prepare();
    const again = await driver.networks().prepare();

    expect(report.created).toEqual(["hydra-acme-net-1"]);
    expect(again.created).toEqual([]);
    expect(report.findings.map((finding) => [finding.code, finding.level])).toEqual([
      ["network-subnet", "error"],
      ["network-unplanned", "warning"],
      ["network-overlap", "error"],
      ["network-overlap", "error"],
    ]);
    const creates = tool.calls().filter((call) => call.args[1] === "create");
    expect(creates.map((call) => call.args)).toEqual([
      ["network", "create", "--subnet", "10.20.0.0/24", "--label", "org.r5nlabs.hydra.fleet=acme", "hydra-acme-net-1"],
    ]);
    expect(tool.calls().some((call) => call.args.includes("--internal") || call.args[1] === "delete")).toBe(false);
  });
});

describe("apple-container driver", () => {
  test("creates each guest from its digest on a free pool network with dropped capabilities and no host shares", async () => {
    const { driver, tool } = await prepared();

    const slot = await driver.create(SPEC);

    expect(slot).toEqual({ driver: "apple-container", name: SPEC.name, pool: "linux" });
    const create = tool.calls().find((call) => call.args[0] === "create")?.args;
    expect(create).toEqual([
      "create",
      "--name",
      SPEC.name,
      "--network",
      "hydra-acme-net-1",
      "--cpus",
      "2",
      "--memory",
      "3072M",
      "--dns",
      "1.1.1.1",
      "--label",
      "org.r5nlabs.hydra.fleet=acme",
      "--label",
      "org.r5nlabs.hydra.pool=linux",
      "--label",
      "org.r5nlabs.hydra.secret-bearing=false",
      "--cap-drop",
      "ALL",
      "--cap-add",
      "SETGID",
      "--cap-add",
      "SETUID",
      "--tmpfs",
      "/run/hydra",
      IMAGE,
      "/opt/hydra-guest/init",
    ]);
    expect(await driver.state(slot)).toEqual({ kind: "preparing" });
  });

  test("Docker pools get the fixed capability list, and only pools that ask get Rosetta", async () => {
    const { driver, tool } = await prepared();

    await driver.create({ ...SPEC, docker: true, foreignArch: true, name: "hydra-acme-docker-0a0a0a", pool: "docker" });

    const args = tool.calls().find((call) => call.args[0] === "create")?.args ?? [];
    const added = args.flatMap((arg, index) => (args[index - 1] === "--cap-add" ? [arg] : []));
    expect(added).toEqual([
      "AUDIT_WRITE",
      "CHOWN",
      "DAC_OVERRIDE",
      "FOWNER",
      "FSETID",
      "KILL",
      "MKNOD",
      "NET_ADMIN",
      "NET_BIND_SERVICE",
      "NET_RAW",
      "SETFCAP",
      "SETGID",
      "SETPCAP",
      "SETUID",
      "SYS_ADMIN",
      "SYS_CHROOT",
      "SYS_PTRACE",
    ]);
    expect(args).toContain("--rosetta");
    expect(args.slice(args.indexOf("--cap-drop"), args.indexOf("--cap-drop") + 2)).toEqual(["--cap-drop", "ALL"]);
  });

  test("never reuses a network that any container is attached to, and runs out instead of sharing", async () => {
    const { driver, tool } = await prepared({ containers: [stranger("someone-else", "hydra-acme-net-1")] });

    const [first, second] = await Promise.all([
      driver.create({ ...SPEC, name: "hydra-acme-linux-000001" }),
      driver.create({ ...SPEC, name: "hydra-acme-linux-000002" }),
    ]);
    await driver.create({ ...SPEC, name: "hydra-acme-linux-000003" });
    const exhausted = await failure(driver.create({ ...SPEC, name: "hydra-acme-linux-000004" }));

    const networks = Object.fromEntries(tool.read().containers.map((container) => [container.id, container.networks]));
    expect(networks).toEqual({
      [first.name]: ["hydra-acme-net-2"],
      [second.name]: ["hydra-acme-net-3"],
      "hydra-acme-linux-000003": ["hydra-acme-net-4"],
      "someone-else": ["hydra-acme-net-1"],
    });
    expect(exhausted.reason).toBe("no-network");
    expect((await driver.capacity()).guests).toBe(0);
  });

  test("starts the guest, waits for its init and hands the configuration over stdin only", async () => {
    const { driver, tool } = await prepared({ processesAfterAccept: ["sh", "Runner.Listener", "Runner.Worker"] });
    const slot = await driver.create(SPEC);

    await driver.start(slot);
    expect(await driver.state(slot)).toEqual({ kind: "running" });
    await driver.runJit(slot, stdinSecret(JIT_VALUE));

    expect(tool.read().containers[0]?.accepted).toBe(`${JIT_VALUE}\n`);
    expect(await driver.state(slot)).toEqual({ busy: true, kind: "runner-alive" });
    const calls = tool.calls();
    expect(calls.filter((call) => call.stdin !== "").map((call) => call.args)).toEqual([
      ["exec", "--interactive", SPEC.name, "/opt/hydra-guest/accept"],
    ]);
    expect(calls.some((call) => call.args.some((arg) => arg.includes(JIT_VALUE)))).toBe(false);
    expect(calls.some((call) => call.args.some((arg) => SHARE_FLAGS.includes(arg)))).toBe(false);
  });

  test("a refused configuration is redacted from the error, and a runner that never starts fails runJit", async () => {
    const { driver, tool } = await prepared({ processesAfterAccept: ["sh"] });
    const slot = await driver.create(SPEC);
    await driver.start(slot);
    const silent = await driver.create({ ...SPEC, name: "hydra-acme-linux-0b0b0b" });
    await driver.start(silent);

    const neverStarted = await failure(driver.runJit(silent, stdinSecret(JIT_VALUE)));
    tool.update((state) => {
      state.fail.exec = "accept refused {stdin}";
    });
    const refused = await failure(driver.runJit(slot, stdinSecret(JIT_VALUE)));

    expect(neverStarted.reason).toBe("not-ready");
    expect(refused.reason).toBe("failed");
    expect(refused.message).toContain("[redacted]");
    expect(refused.message).not.toContain(JIT_VALUE);
    expect(JSON.stringify(refused)).not.toContain(JIT_VALUE);
  });

  test("start fails when the guest stops before its init is ready", async () => {
    const { driver, tool } = await prepared({ readyAfterStart: false });
    const slot = await driver.create(SPEC);
    const stopper = setTimeout(() => {
      tool.update((state) => {
        for (const container of state.containers) container.state = "stopped";
      });
    }, 200);

    const error = await failure(driver.start(slot));
    clearTimeout(stopper);

    expect(error.reason).toBe("not-ready");
    expect(error.message).toContain("the guest stopped before its init was ready");
  });

  test("destroy stops and deletes the guest, gives its network back and verifyGone proves it", async () => {
    const { driver, tool } = await prepared();
    const slot = await driver.create(SPEC);
    await driver.start(slot);

    await driver.destroy(slot);
    const proof = await driver.verifyGone(slot);
    const reused = await driver.create({ ...SPEC, name: "hydra-acme-linux-4d5e6f" });

    expect(proof).toEqual({ checked: ["container"], leftovers: [] });
    expect(await driver.state(slot)).toEqual({ kind: "gone" });
    expect(
      tool
        .calls()
        .map((call) => call.args[0])
        .filter((verb) => verb === "stop" || verb === "delete"),
    ).toEqual(["stop", "delete"]);
    expect(tool.read().containers.find((container) => container.id === reused.name)?.networks).toEqual([
      "hydra-acme-net-1",
    ]);
  });

  test("a failed delete leaves the guest listed as a leftover", async () => {
    const { driver, tool } = await prepared();
    const slot = await driver.create(SPEC);
    tool.update((state) => {
      state.fail.delete = "delete refused";
    });

    const error = await failure(driver.destroy(slot));
    const proof = await driver.verifyGone(slot);

    expect(error.reason).toBe("failed");
    expect(error.message).toContain("delete refused");
    expect(proof.leftovers).toEqual([`container ${SPEC.name} (stopped)`]);
  });

  test("a guest whose configuration shares anything with the host is deleted and refused", async () => {
    const { driver, tool } = await prepared({
      extraMounts: [{ destination: "/home/runner/host", type: { virtiofs: {} } }],
    });

    const error = await failure(driver.create(SPEC));

    expect(error.reason).toBe("refused-config");
    expect(error.message).toContain("it mounts more than its RAM disk");
    expect(tool.read().containers).toEqual([]);
    expect((await driver.networks().status()).free).toHaveLength(NETWORK_COUNT);
  });

  test("a guest or a container whose configuration cannot be read in full is refused", async () => {
    const { driver, tool } = await prepared({ omitFields: ["ssh", "publishedSockets"] });

    const unread = await failure(driver.create(SPEC));
    const leftAfterRefusal = tool.read().containers;
    tool.update((state) => {
      state.omitFields = ["networks"];
      state.containers.push(stranger("someone-else", "hydra-acme-net-1"));
    });
    const blocked = await failure(driver.create(SPEC));

    expect(unread.reason).toBe("refused-config");
    expect(unread.message).toContain("its configuration does not show publishedSockets, ssh");
    expect(leftAfterRefusal).toEqual([]);
    expect(blocked.reason).toBe("no-network");
    expect(blocked.message).toContain("does not show the networks of someone-else");
    expect((await driver.networks().status()).free).toEqual([]);
  });

  test("create refuses guests that are not this fleet's, macOS guests and images without a digest", async () => {
    const { driver, tool } = await prepared();

    const cases: [Partial<SlotSpec>, AppleContainerFailure][] = [
      [{ name: "hydra-other-linux-1a2b3c" }, "invalid-name"],
      [{ name: "linux-1a2b3c" }, "invalid-name"],
      [{ guestOs: "macos" }, "wrong-guest"],
      [{ image: "localhost/hydra/runner-linux:2.338.2-arm64" }, "refused-config"],
      [{ image: `--rosetta@${DIGEST}` }, "refused-config"],
    ];
    for (const [change, reason] of cases) {
      expect((await failure(driver.create({ ...SPEC, ...change }))).reason).toBe(reason);
    }
    expect(tool.calls().some((call) => call.args[0] === "create")).toBe(false);
  });

  test("a fleet's guest DNS servers must be public IPv4 addresses", () => {
    const fleet = (dns: readonly string[]) => () =>
      appleContainerDriver({ fleet: { dns, id: FLEET, networks: RANGE } });
    const refused = [
      "10.0.0.53",
      "100.100.100.100",
      "127.0.0.1",
      "169.254.169.254",
      "0.0.0.0",
      "255.255.255.255",
      "192.0.2.53",
      "dns.example.com",
      "2606:4700:4700::1111",
    ];

    for (const server of refused) expect(fleet(["9.9.9.9", server])).toThrow("must be a public IPv4 address");
    expect(fleet([])).toThrow("at least one DNS server");
    expect(fleet(["9.9.9.9", "1.0.0.1"])).not.toThrow();
  });

  test("a hung call is stopped at its limit,and three in a row stop new guests until a host check passes", async () => {
    const { driver, tool } = await prepared({}, HANG_LIMITS);
    tool.update((state) => {
      state.hang = ["list"];
    });

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const started = Date.now();
      expect((await failure(driver.list())).reason).toBe("timeout");
      expect(Date.now() - started).toBeLessThan(5000);
    }
    const health = await driver.health();
    const refused = await failure(driver.create(SPEC));
    tool.update((state) => {
      state.hang = [];
    });
    const stillRefused = await failure(driver.create(SPEC));
    expect((await driver.checkHost()).findings).toEqual([]);
    const recovered = await driver.create(SPEC);

    expect(health.findings.map((finding) => finding.code)).toEqual(["unresponsive", "network-pool"]);
    expect(stillRefused.reason).toBe("unavailable");
    expect(refused.reason).toBe("unavailable");
    expect(recovered.name).toBe(SPEC.name);
  });

  test("lists only this fleet's labelled guests and reads logs only from pools without secrets", async () => {
    const { driver, tool } = await prepared({ logs: "\u001b[31mConnected to GitHub\u0007\nListening for Jobs\n" });
    const plain = await driver.create(SPEC);
    const secret = await driver.create({
      ...SPEC,
      name: "hydra-acme-release-abcdef",
      pool: "release",
      secretBearing: true,
    });
    tool.update((state) => {
      state.containers.push(
        { ...stranger("hydra-acme-linux-ffffff", "hydra-acme-net-4"), labels: {} },
        { ...stranger("hydra-other-linux-eeeeee", "x"), labels: { "org.r5nlabs.hydra.fleet": "other" } },
      );
    });

    const listed = await driver.list();
    const chunks = [];
    for await (const chunk of driver.logs(plain, { bytes: 1000 })) chunks.push(chunk);
    const secretChunks = [];
    for await (const chunk of driver.logs(secret, { bytes: 1000 })) secretChunks.push(chunk);

    expect(listed).toEqual([plain, secret]);
    expect(chunks).toEqual([{ file: "console.log", text: "[31mConnected to GitHub\nListening for Jobs\n" }]);
    expect(secretChunks).toEqual([]);
    expect(tool.calls().filter((call) => call.args[0] === "logs")).toHaveLength(1);
  });

  test("keeps only the tail of a guest's console output, up to the log limit", async () => {
    const { driver } = await prepared({ logs: `${"x".repeat(200_000)}\nListening for Jobs\n` });
    const slot = await driver.create(SPEC);

    const chunks = [];
    for await (const chunk of driver.logs(slot, { bytes: 64 })) chunks.push(chunk);

    expect(chunks).toEqual([{ file: "console.log", text: `${"x".repeat(44)}\nListening for Jobs\n` }]);
  });

  test("checkHost requires the pinned tool and services versions and names a missing tool", async () => {
    const cases: [Partial<FakeContainerState>, readonly string[]][] = [
      [{}, []],
      [{ version: "1.6.1" }, ["tool-version"]],
      [{ services: undefined }, ["services"]],
      [{ services: "container-apiserver version 1.6.0 (build: release, commit: 1)" }, ["services-version"]],
    ];
    for (const [state, codes] of cases) {
      const { driver } = setup(state);
      expect((await driver.checkHost()).findings.map((finding) => finding.code)).toEqual([...codes]);
    }
    const missing = appleContainerDriver({ binary: "/nonexistent/container" });
    expect((await missing.checkHost()).findings.map((finding) => finding.code)).toEqual(["tool-missing"]);
  });
});
