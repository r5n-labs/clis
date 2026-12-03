import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { BudgetUnavailableError } from "../src/drivers/budget";
import { stdinSecret } from "../src/drivers/secret";
import { softnetBlockList, type TartError, type TartLimits, tartDriver } from "../src/drivers/tart";
import type { SlotHandle, SlotSpec } from "../src/drivers/types";
import { NON_ROUTABLE_BLOCKS } from "../src/net";
import { type FakeTartState, fakeTartTool } from "./helpers/fake-tart";

const FLEET = "acme";
const GENERAL = "golden-macos-general-0a1b2c3d4e5f";
const SECRET = "golden-macos-secret-0a1b2c3d4e5f";
const JIT_VALUE = "eyJydW5uZXIiOiJtYWNvcy0xYTJiM2MiLCJ3b3JrIjoiX3dvcmsifQ==";
const FAST: Partial<TartLimits> = { exitMs: 300, pollMs: 20, readyMs: 3000, runnerMs: 3000, stopMs: 3000 };
const HANG_LIMITS: Partial<TartLimits> = { ...FAST, callMs: 600 };
const BLOCKS = ["10.0.0.0/8", "192.168.0.0/16"];
const roots: string[] = [];
const handles: SlotHandle[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
  handles.splice(0);
});

function spec(name: string, overrides: Partial<SlotSpec> = {}): SlotSpec {
  return {
    cpus: 4,
    diskGiB: 60,
    docker: false,
    foreignArch: false,
    guestOs: "macos",
    image: GENERAL,
    memoryMiB: 8192,
    name,
    pool: "macos",
    secretBearing: false,
    ...overrides,
  };
}

function setup(state: Partial<FakeTartState> = {}, limits = FAST) {
  const tool = fakeTartTool(state);
  roots.push(tool.root);
  tool.vm(GENERAL, "darwin");
  tool.vm(SECRET, "darwin");
  const open = () =>
    tartDriver({
      binary: tool.binary,
      blocks: BLOCKS,
      fleet: { id: FLEET, stateDir: join(tool.root, "state") },
      limits,
      store: tool.store,
    });
  return { driver: open(), open, tool };
}

async function failure(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error("expected a failure");
}

describe("tart driver", () => {
  test("runs one job in a clone of the golden behind softnet and leaves nothing behind", async () => {
    const { driver, tool } = setup();
    const slot = await driver.create(spec("hydra-acme-macos-1a2b3c"));
    expect(await driver.state(slot)).toEqual({ kind: "preparing" });
    await driver.start(slot);
    expect(await driver.state(slot)).toEqual({ kind: "running" });

    await driver.runJit(slot, stdinSecret(JIT_VALUE));
    expect(await driver.state(slot)).toEqual({ busy: false, kind: "runner-alive" });
    tool.update((state) => {
      const vm = state.vms[slot.name];
      if (vm) vm.processes = ["Runner.Listener", "Runner.Worker"];
    });
    expect(await driver.state(slot)).toEqual({ busy: true, kind: "runner-alive" });
    tool.update((state) => {
      const vm = state.vms[slot.name];
      if (vm) Object.assign(vm, { exit: 0, processes: [] });
    });
    expect(await driver.state(slot)).toEqual({ code: 0, kind: "exited" });

    await driver.destroy(slot);
    expect(await driver.verifyGone(slot)).toEqual({ checked: ["store", "process"], leftovers: [] });
    expect(await driver.state(slot)).toEqual({ kind: "gone" });

    const calls = tool.calls();
    const run = calls.find((call) => call.args[0] === "run");
    expect(run?.args).toEqual([
      "run",
      "--no-graphics",
      "--no-audio",
      "--net-softnet",
      `--net-softnet-block=${BLOCKS.join(",")}`,
      slot.name,
    ]);
    expect(calls.map((call) => call.args.slice(0, 2).join(" "))).toContain(`clone ${GENERAL}`);
    expect(calls.find((call) => call.args[0] === "set")?.args).toEqual([
      "set",
      slot.name,
      "--cpu",
      "4",
      "--memory",
      "8192",
      "--disk-size",
      "60",
    ]);
    const accept = calls.find((call) => call.args.includes("/opt/hydra-guest/accept"));
    expect(accept).toEqual({ args: ["exec", "-i", slot.name, "/opt/hydra-guest/accept"], stdin: `${JIT_VALUE}\n` });
    for (const call of calls) {
      expect(call.args.join(" ")).not.toContain(JIT_VALUE);
      expect(call.args).not.toContain("list");
      expect(call.args.some((arg) => ["--dir", "--suspendable", "suspend", "--net-bridged"].includes(arg))).toBe(false);
    }
  });

  test("lists this fleet's guests from the store, never with tart list", async () => {
    const { driver, tool } = setup();
    const slot = await driver.create(spec("hydra-acme-macos-1a2b3c"));
    tool.vm("hydra-zeta-macos-4d5e6f", "darwin");
    tool.vm("hydra-acme-linux-778899", "linux");

    expect(await driver.list()).toEqual([
      { driver: "tart", name: "hydra-acme-linux-778899", pool: "" },
      { driver: "tart", name: slot.name, pool: "macos" },
    ]);
    expect(tool.calls().some((call) => call.args[0] === "list")).toBe(false);
  });

  test("refuses a golden of the wrong guest or secrecy, and a name outside the fleet", async () => {
    const { driver } = setup();
    const secret = await failure(driver.create(spec("hydra-acme-release-1a2b3c", { secretBearing: true })));
    const linux = await failure(driver.create(spec("hydra-acme-linux-1a2b3c", { guestOs: "linux" })));
    const general = await failure(driver.create(spec("hydra-acme-macos-1a2b3c", { image: SECRET })));
    const foreign = await failure(driver.create(spec("hydra-zeta-macos-1a2b3c")));

    expect((secret as TartError).reason).toBe("refused-config");
    expect(secret.message).toContain("is not a secret-bearing macos golden");
    expect((linux as TartError).reason).toBe("refused-config");
    expect((general as TartError).reason).toBe("refused-config");
    expect((foreign as TartError).reason).toBe("invalid-name");
  });

  test("refuses a third macOS VM and a start the host's VM limit refuses as budget unavailable", async () => {
    const { driver, tool } = setup();
    const first = await driver.create(spec("hydra-acme-macos-000001"));
    const second = await driver.create(spec("hydra-acme-release-000002", { image: SECRET, secretBearing: true }));
    const third = await driver.create(spec("hydra-acme-macos-000003"));
    await driver.start(first);
    await driver.start(second);

    const refused = await failure(driver.start(third));
    expect(refused).toBeInstanceOf(BudgetUnavailableError);
    expect(tool.calls().filter((call) => call.args[0] === "run")).toHaveLength(2);

    await driver.destroy(first);
    tool.update((state) => {
      state.runFailure = 'Error Domain=VZErrorDomain Code=6 "The number of virtual machines exceeds the limit."';
    });
    const limit = await failure(driver.start(third));
    expect(limit).toBeInstanceOf(BudgetUnavailableError);
    expect(limit.message).toContain("Virtualization.framework refused another VM");

    tool.update((state) => {
      state.runFailure = "the disk is damaged";
    });
    const broken = await failure(driver.start(third));
    expect((broken as TartError).reason).toBe("not-ready");
    expect(broken.message).toContain("the disk is damaged");
    await driver.destroy(second);
    await driver.destroy(third);
  });

  test("a restarted driver adopts a running guest, and destroy kills a tart run that outlives tart stop", async () => {
    const { driver, open, tool } = setup();
    const slot = await driver.create(spec("hydra-acme-macos-1a2b3c"));
    await driver.start(slot);
    await driver.runJit(slot, stdinSecret(JIT_VALUE));

    const restarted = open();
    expect(await restarted.state(slot)).toEqual({ busy: false, kind: "runner-alive" });
    tool.update((state) => {
      state.fail.stop = "the guest did not answer";
    });
    await restarted.destroy(slot);

    expect(await restarted.verifyGone(slot)).toEqual({ checked: ["store", "process"], leftovers: [] });
    expect(tool.calls().filter((call) => call.args[0] === "delete")).toHaveLength(1);
  });

  test("deletes the clone and its record when sizing fails", async () => {
    const { driver, tool } = setup({ fail: { set: "the disk cannot shrink" } });
    const refused = await failure(driver.create(spec("hydra-acme-macos-1a2b3c")));

    expect((refused as TartError).reason).toBe("failed");
    expect(existsSync(join(tool.store, "vms", "hydra-acme-macos-1a2b3c"))).toBe(false);
    expect(existsSync(join(tool.root, "state", "hydra-acme-macos-1a2b3c.json"))).toBe(false);
  });

  test("a hung call is stopped at its limit, and three in a row stop new guests until a host check passes", async () => {
    const { driver, tool } = setup({}, HANG_LIMITS);
    const slot = await driver.create(spec("hydra-acme-macos-000001"));
    tool.update((state) => {
      state.hang = ["exec"];
    });
    const hung = async () => (await failure(driver.runJit(slot, stdinSecret(JIT_VALUE)))) as TartError;

    expect((await hung()).reason).toBe("timeout");
    expect((await hung()).reason).toBe("timeout");
    await driver.create(spec("hydra-acme-macos-000002"));
    expect((await hung()).reason).toBe("timeout");
    expect((await hung()).reason).toBe("timeout");
    await driver.create(spec("hydra-acme-macos-000003"));
    for (let attempt = 0; attempt < 3; attempt += 1) expect((await hung()).reason).toBe("timeout");
    const refused = (await failure(driver.create(spec("hydra-acme-macos-000004")))) as TartError;
    tool.update((state) => {
      state.hang = [];
    });
    const stillRefused = (await failure(driver.create(spec("hydra-acme-macos-000004")))) as TartError;
    expect((await driver.checkHost()).findings.map((finding) => finding.code)).not.toContain("tool-failed");
    const recovered = await driver.create(spec("hydra-acme-macos-000004"));

    expect(refused.reason).toBe("unavailable");
    expect(stillRefused.reason).toBe("unavailable");
    expect(recovered.name).toBe("hydra-acme-macos-000004");
  });

  test("copies the runner log only from guests without secrets", async () => {
    const { driver, tool } = setup({ logs: "[RUNNER] job done\u0007\n" });
    const general = await driver.create(spec("hydra-acme-macos-1a2b3c"));
    const secret = await driver.create(spec("hydra-acme-release-4d5e6f", { image: SECRET, secretBearing: true }));
    await driver.start(general);
    await driver.start(secret);

    const read = async (slot: SlotHandle) => {
      const chunks = [];
      for await (const chunk of driver.logs(slot, { bytes: 1024 })) chunks.push(chunk);
      return chunks;
    };
    expect(await read(general)).toEqual([{ file: "Runner.log", text: "[RUNNER] job done\n" }]);
    expect(await read(secret)).toEqual([]);
    expect(tool.calls().filter((call) => call.args.join(" ").includes("_diag"))).toHaveLength(1);
    await driver.destroy(general);
    await driver.destroy(secret);
    expect(existsSync(join(tool.store, "vms", general.name))).toBe(false);
  });

  test("checks the pinned Tart version and finds no setuid softnet on a bare PATH", async () => {
    const { driver, tool } = setup({ version: "2.41.0" });
    const { findings } = await driver.checkHost();

    expect(findings).toContainEqual(
      expect.objectContaining({
        code: "tool-version",
        detail: `${tool.binary} is version 2.41.0; Hydra is pinned to 2.42.0`,
      }),
    );
    expect(findings.map((finding) => finding.code)).toContain("softnet-missing");
  });
});

test("the softnet block list covers private and special ranges and adds the host's public addresses", () => {
  const blocks = softnetBlockList({
    en0: [{ address: "192.168.1.20", cidr: null, family: "IPv4", internal: false, mac: "", netmask: "" }],
    en1: [{ address: "203.0.113.7", cidr: null, family: "IPv4", internal: false, mac: "", netmask: "" }],
    utun0: [{ address: "100.101.102.103", cidr: null, family: "IPv4", internal: false, mac: "", netmask: "" }],
    v6: [{ address: "fe80::1", cidr: null, family: "IPv6", internal: false, mac: "", netmask: "", scopeid: 0 }],
  });

  expect(blocks).toEqual([...NON_ROUTABLE_BLOCKS, "203.0.113.7/32"]);
  expect(blocks).toContain("100.64.0.0/10");
  expect(blocks).toContain("169.254.0.0/16");
});
