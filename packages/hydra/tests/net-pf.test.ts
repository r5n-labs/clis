import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseHostBudget } from "../src/host/budget";
import {
  anchorDifferences,
  anchorInputs,
  BLOCKED_DESTINATIONS,
  guestRanges,
  type HostInterfaces,
  PF_ANCHOR,
  pfctl,
  pfFirewall,
  renderAnchor,
} from "../src/net";
import { type FakePfctl, fakePfctl } from "./helpers/fake-pfctl";
import { removeRoots, tempRoot } from "./helpers/host";

const PRIVATE_MODE = 0o600;
const MODE_BITS = 0o777;
const GUEST_RANGES = ["10.64.0.0/18", "10.80.0.0/20"];
const roots: string[] = [];

afterEach(() => removeRoots(roots));

function host(extra: HostInterfaces = {}): HostInterfaces {
  return {
    bridge0: [{ address: "169.254.10.2", family: "IPv4" }],
    bridge100: [
      { address: "10.64.0.1", family: "IPv4" },
      { address: "fe80::1", family: "IPv6" },
    ],
    en0: [
      { address: "192.0.2.10", family: "IPv4" },
      { address: "2001:db8::10", family: "IPv6" },
    ],
    lo0: [{ address: "127.0.0.1", family: 4 }],
    ...extra,
  };
}

type Firewall = { firewall: ReturnType<typeof pfFirewall>; lines: string[]; pf: FakePfctl; stateDir: string };

function firewall(options: { interfaces?: () => HostInterfaces; pf?: FakePfctl; timeoutMs?: number } = {}): Firewall {
  const root = tempRoot(roots, "hydra-pf-");
  const pf = options.pf ?? fakePfctl(join(root, "bin"));
  const lines: string[] = [];
  const stateDir = join(root, "state");
  return {
    firewall: pfFirewall({
      guestRanges: GUEST_RANGES,
      interfaces: options.interfaces ?? (() => host()),
      log: (line) => lines.push(line),
      pfctl: pfctl({ binary: pf.binary, timeoutMs: options.timeoutMs }),
      stateDir: tempStateDir(stateDir),
    }),
    lines,
    pf,
    stateDir,
  };
}

function tempStateDir(path: string): string {
  Bun.spawnSync(["mkdir", "-p", "-m", "700", path]);
  return path;
}

describe("pf anchor rendering", () => {
  test("matches only guest ranges and blocks the host, private, link-local and multicast destinations", () => {
    const rendered = renderAnchor(anchorInputs(GUEST_RANGES, host()));

    expect(rendered.rules).toEqual([
      "block drop in quick inet from <hydra_guests> to <hydra_self>",
      "block drop in quick inet from <hydra_guests> to <hydra_block4>",
      "block drop in quick on bridge100 inet6 all",
      "pass in quick inet proto tcp from <hydra_guests> to any flags S/SA keep state",
      "pass in quick inet proto udp from <hydra_guests> to any keep state",
      "pass in quick inet proto icmp from <hydra_guests> to any keep state",
    ]);
    expect(rendered.tables.hydra_guests).toEqual(GUEST_RANGES);
    expect(rendered.tables.hydra_self).toEqual(["10.64.0.1", "127.0.0.1", "169.254.10.2", "192.0.2.10"]);
    for (const range of ["10.0.0.0/8", "100.64.0.0/10", "169.254.0.0/16", "172.16.0.0/12", "192.168.0.0/16"]) {
      expect(BLOCKED_DESTINATIONS).toContain(range);
    }
    expect(BLOCKED_DESTINATIONS).toContain("224.0.0.0/4");
    expect(rendered.text.split("\n").slice(0, 3)).toEqual([
      "table <hydra_guests> const { 10.64.0.0/18, 10.80.0.0/20 }",
      `table <hydra_block4> const { ${BLOCKED_DESTINATIONS.join(", ")} }`,
      "table <hydra_self> persist { 10.64.0.1, 127.0.0.1, 169.254.10.2, 192.0.2.10 }",
    ]);
  });

  test("takes as guest bridges only bridge interfaces with an address in a guest range, and never odd names", () => {
    const inputs = anchorInputs(
      GUEST_RANGES,
      host({
        bridge101: [{ address: "10.80.3.1", family: "IPv4" }],
        bridge102: [{ address: "192.168.64.1", family: "IPv4" }],
        "bridge9 inet6 all\npass": [{ address: "10.64.1.1", family: "IPv4" }],
        utun4: [{ address: "10.64.2.1; pass", family: "IPv4" }],
      }),
    );

    expect(inputs.bridges).toEqual(["bridge100", "bridge101"]);
    expect(inputs.self).not.toContain("10.64.2.1; pass");
    expect(inputs.clashes).toEqual(["interface address 10.64.1.1"]);
  });

  test("names each rule and table entry that differs", () => {
    const rendered = renderAnchor(anchorInputs(GUEST_RANGES, host()));
    const loaded = {
      rules: rendered.rules.filter((rule) => !rule.includes("hydra_self")),
      tables: { ...rendered.tables, hydra_block4: null, hydra_self: [...rendered.tables.hydra_self, "203.0.113.9"] },
    };

    expect(anchorDifferences(rendered, loaded)).toEqual([
      "rule missing: block drop in quick inet from <hydra_guests> to <hydra_self>",
      "table <hydra_block4> is not loaded",
      "table <hydra_self> also holds 203.0.113.9",
    ]);
    expect(anchorDifferences(rendered, rendered)).toEqual([]);
  });

  test("covers every fleet's guest range from the host budget", () => {
    const budget = parseHostBudget({
      fleets: {
        acme: { account: "_acme", ceilings: { linux: "none" }, guestRange: "10.64.0.0/18" },
        beta: { account: "_beta", ceilings: { "macos-vm": 1 } },
      },
      memoryMiB: 8192,
    });

    expect(guestRanges(budget)).toEqual(["10.64.0.0/18"]);
  });
});

describe("pf firewall", () => {
  test("takes an enable reference, loads the anchor from a private file and reads it back as rendered", async () => {
    const { firewall: pf, pf: fake, stateDir } = firewall();

    const status = await pf.check();

    expect(status).toMatchObject({ enforced: true, findings: [], reference: true, state: "ok" });
    expect(status.bridges).toEqual(["bridge100"]);
    const state = fake.read();
    expect(state.enabled).toBe(true);
    expect(state.tokens).toHaveLength(1);
    expect(state.loads).toHaveLength(1);
    expect(state.loads[0]).toMatchObject({ anchor: PF_ANCHOR, mode: PRIVATE_MODE });
    expect(statSync(join(stateDir, "pf-reference.json")).mode & MODE_BITS).toBe(PRIVATE_MODE);
    expect(JSON.stringify(status)).not.toContain(state.tokens[0] as string);
    expect(fake.calls().every((args) => !args.includes("-F") && !args.includes("-d"))).toBe(true);
  });

  test("replaces the reference a previous daemon recorded only after it holds a new one", async () => {
    const first = firewall();
    await first.firewall.check();
    const [old] = first.pf.read().tokens;

    const second = pfFirewall({
      guestRanges: GUEST_RANGES,
      interfaces: () => host(),
      log: () => undefined,
      pfctl: pfctl({ binary: first.pf.binary }),
      stateDir: first.stateDir,
    });
    expect(await second.check()).toMatchObject({ enforced: true, state: "ok" });

    const calls = first.pf.calls().map((args) => args.join(" "));
    expect(calls.lastIndexOf("-E")).toBeLessThan(calls.indexOf(`-X ${old}`));
    expect(first.pf.read().tokens).toHaveLength(1);
    expect(first.pf.read().tokens).not.toContain(old);
    expect(first.pf.read().enabled).toBe(true);
  });

  test("keeps its new reference when the recorded one is gone, and names neither token", async () => {
    const first = firewall();
    await first.firewall.check();
    const [old] = first.pf.read().tokens;
    first.pf.update((state) => {
      state.tokens = [];
    });
    const lines: string[] = [];

    const second = pfFirewall({
      guestRanges: GUEST_RANGES,
      interfaces: () => host(),
      log: (line) => lines.push(line),
      pfctl: pfctl({ binary: first.pf.binary }),
      stateDir: first.stateDir,
    });
    const status = await second.check();

    expect(status).toMatchObject({ enforced: true, reference: true, state: "ok" });
    expect(status.findings).toEqual([expect.objectContaining({ code: "reference-release", level: "warning" })]);
    expect(status.findings[0]?.detail).toContain("pfctl -X <token> exited with code 1");
    const [fresh] = first.pf.read().tokens;
    for (const token of [old, fresh]) {
      expect(JSON.stringify(status)).not.toContain(token as string);
      expect(lines.join("\n")).not.toContain(token as string);
    }
  });

  test("does not hold while the anchor fails to load, and loads it at the next check", async () => {
    const { firewall: pf, pf: fake } = firewall();
    fake.update((state) => {
      state.fail = { "-f": "pfctl: Syntax error in config file: pf rules not loaded" };
    });

    const refused = await pf.check();

    expect(refused).toMatchObject({ enforced: false, loadedAt: null, state: "failing" });
    expect(refused.findings[0]?.detail).toContain("pf rules not loaded");
    fake.update((state) => {
      state.fail = {};
    });
    expect(await pf.check()).toMatchObject({ enforced: true, state: "ok" });
    expect(fake.read().loads).toHaveLength(1);
  });

  test("does not load an anchor whose guest ranges hold an address of another host interface", async () => {
    const { firewall: pf, pf: fake } = firewall({
      interfaces: () => host({ en1: [{ address: "10.80.0.20", family: "IPv4" }] }),
    });

    const status = await pf.check();

    expect(status).toMatchObject({ enforced: false, loadedAt: null, state: "failing" });
    expect(status.findings[0]).toMatchObject({ code: "guest-range-clash", level: "error" });
    expect(status.findings[0]?.detail).toContain("en1 address 10.80.0.20");
    expect(fake.read().loads).toEqual([]);
  });

  test("refuses anchors, tables and files that are not Hydra's before running pfctl", async () => {
    const root = tempRoot(roots, "hydra-pf-");
    const fake = fakePfctl(join(root, "bin"));
    const tool = pfctl({ binary: fake.binary });

    await expect(tool.anchorRules("com.apple/250.ApplicationFirewall")).rejects.toThrow("was refused");
    await expect(tool.anchorRules("com.apple/other")).rejects.toThrow("was refused");
    await expect(tool.load("com.apple", join(root, "anchor.conf"))).rejects.toThrow("was refused");
    await expect(tool.load(PF_ANCHOR, "-Fa")).rejects.toThrow("was refused");
    await expect(tool.table(PF_ANCHOR, "-Fa")).rejects.toThrow("was refused");
    await expect(tool.table("com.apple/hydra/x", "hydra_self")).rejects.toThrow("was refused");
    await expect(tool.release("1 -d")).rejects.toThrow("not a number");
    expect(fake.calls()).toEqual([]);
  });

  test("restores an anchor changed outside the daemon and records what changed", async () => {
    const { firewall: pf, pf: fake } = firewall();
    await pf.check();
    fake.update((state) => {
      const anchor = state.anchors[PF_ANCHOR];
      if (anchor) anchor.rules = anchor.rules.filter((rule) => !rule.includes("hydra_block4"));
    });

    const status = await pf.check();

    expect(status).toMatchObject({ enforced: true, state: "ok" });
    expect(status.lastDrift?.differences).toEqual([
      "rule missing: block drop in quick inet from <hydra_guests> to <hydra_block4>",
    ]);
    expect(fake.read().loads).toHaveLength(2);
    expect(fake.read().anchors[PF_ANCHOR]?.rules).toContain(
      "block drop in quick inet from <hydra_guests> to <hydra_block4>",
    );
  });

  test("re-renders when a guest bridge appears without calling it a change outside the daemon", async () => {
    let interfaces = host();
    const { firewall: pf, lines, pf: fake } = firewall({ interfaces: () => interfaces });
    await pf.check();
    interfaces = host({ bridge101: [{ address: "10.80.0.1", family: "IPv4" }] });

    const status = await pf.check();

    expect(status.lastDrift).toBeNull();
    expect(status.bridges).toEqual(["bridge100", "bridge101"]);
    expect(fake.read().anchors[PF_ANCHOR]?.rules).toContain("block drop in quick on bridge101 inet6 all");
    expect(lines.at(-1)).toContain("the guest bridges changed and the host's addresses changed");
    expect((await pf.check()).loadedAt).toBe(status.loadedAt);
    expect(fake.read().loads).toHaveLength(2);
  });

  test("takes a new reference when something disabled pf", async () => {
    const { firewall: pf, pf: fake } = firewall();
    await pf.check();
    fake.update((state) => {
      state.enabled = false;
      state.tokens = [];
    });

    const status = await pf.check();

    expect(status).toMatchObject({ enforced: true, state: "ok" });
    expect(status.findings.map((finding) => finding.code)).toEqual(["pf-disabled"]);
    expect(fake.read()).toMatchObject({ enabled: true, tokens: [expect.any(String)] });
  });

  test("does not hold without the system's anchor point, and never edits the main ruleset", async () => {
    const { firewall: pf, pf: fake } = firewall({ pf: fakePfctl(join(tempRoot(roots), "bin"), { mainRules: [] }) });

    const status = await pf.check();

    expect(status).toMatchObject({ enforced: false, state: "failing" });
    expect(status.findings[0]).toMatchObject({ code: "anchor-point", level: "error" });
    expect(fake.calls().every((args) => args.includes("-a") || !args.includes("-f"))).toBe(true);
  });

  test("does not hold while pfctl fails or hangs, and holds once it answers", async () => {
    const { firewall: pf, pf: fake } = firewall({ timeoutMs: 2000 });
    fake.update((state) => {
      state.fail = { "-E": "pfctl: /dev/pf: Permission denied" };
    });
    const refused = await pf.check();
    expect(refused).toMatchObject({ enforced: false, reference: false, state: "failing" });
    expect(refused.findings[0]?.detail).toContain("pfctl -E exited with code 1: pfctl: /dev/pf: Permission denied");

    fake.update((state) => {
      state.fail = {};
      state.hang = ["-s info"];
    });
    const hung = await pf.check();
    expect(hung.enforced).toBe(false);
    expect(hung.findings[0]?.detail).toContain("pfctl -s info did not answer within 2 s and was stopped");

    fake.update((state) => {
      state.hang = [];
    });
    expect(await pf.check()).toMatchObject({ enforced: true, state: "ok" });
  });

  test("does not hold while a read-back differs from the rendered text, and does not reload it every check", async () => {
    const rule = "pass in quick inet proto udp from <hydra_guests> to any keep state";
    const { firewall: pf, pf: fake } = firewall({
      pf: fakePfctl(join(tempRoot(roots), "bin"), { rewrite: { [rule]: `${rule} (if-bound)` } }),
    });

    const first = await pf.check();
    const second = await pf.check();

    expect(first).toMatchObject({ enforced: false, state: "failing" });
    expect(second).toMatchObject({ enforced: false, state: "failing" });
    expect(first.findings[0]).toMatchObject({ code: "anchor-readback", level: "error" });
    expect(first.findings[0]?.detail).toContain(`rule missing: ${rule}`);
    expect(second.lastDrift).toBeNull();
    expect(fake.read().loads).toHaveLength(1);
  });

  test("answers from its last check while it is fresh", async () => {
    const { firewall: pf, pf: fake } = firewall();
    const first = await pf.check();
    const calls = fake.calls().length;

    expect(await pf.check(60_000)).toBe(first);
    expect(fake.calls()).toHaveLength(calls);
    expect(readFileSync(fake.read().loads[0]?.file as string, "utf8")).toBe(
      renderAnchor(anchorInputs(GUEST_RANGES, host())).text,
    );
  });
});
