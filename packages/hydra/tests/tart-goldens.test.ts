import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TartError } from "../src/drivers/tart";
import {
  buildTartGolden,
  GOLDEN_CHECK_MS,
  type GoldenError,
  type GoldenLimits,
  goldenChecker,
  type ImageBuildError,
  promotedGolden,
  promoteGolden,
  provisionScript,
  readGoldens,
  tartGuestFiles,
  tartGuestLayout,
} from "../src/images";
import { failureOf } from "./helpers/failure";
import { fakeTartTool } from "./helpers/fake-tart";

const BASE = `ghcr.io/acme/macos-base:26@sha256:${"ab".repeat(32)}`;
const FAST: Partial<GoldenLimits> = { bootMs: 3000, pollMs: 20, stopMs: 3000 };
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function setup(state: Parameters<typeof fakeTartTool>[0] = {}) {
  const tool = fakeTartTool(state);
  const home = mkdtempSync(join(tmpdir(), "hydra-golden-home-"));
  roots.push(tool.root, home);
  const build = (secretBearing: boolean, overrides: Partial<Parameters<typeof buildTartGolden>[0]> = {}) =>
    buildTartGolden({
      base: BASE,
      binary: tool.binary,
      blocks: ["10.0.0.0/8"],
      dns: ["1.1.1.1"],
      guestOs: "macos",
      home,
      hostVersion: "27.2.1",
      limits: FAST,
      secretBearing,
      store: tool.store,
      ...overrides,
    });
  return { build, home, tool };
}

const failure = failureOf(Error);

test("a golden build clones the pinned base, provisions it over stdin and records a candidate with hashes", async () => {
  const { build, home, tool } = setup();
  const record = await build(true);

  expect(record).toMatchObject({ base: BASE, guestOs: "macos", status: "candidate", variant: "secret" });
  expect(record.name).toMatch(/^golden-macos-secret-[0-9a-f]{12}$/);
  expect(record.sha256.disk).toBe(new Bun.CryptoHasher("sha256").update(`disk of ${record.name}`).digest("hex"));
  expect(readGoldens(home)).toEqual([record]);
  const provision = tool.calls().find((call) => call.args.includes("sudo"));
  expect(provision?.args).toEqual(["exec", "-i", record.name, "sudo", "-n", "/bin/sh", "-s"]);
  expect(provision?.stdin).toContain("cp -Rp /Users/admin /opt/hydra-guest/home.skel");
  expect(provision?.stdin).toContain("networksetup -setv6off");
  expect(provision?.stdin).toContain("/Library/LaunchDaemons/org.r5nlabs.hydra.ramdisks.plist");
  expect(tool.read().vms[record.name]?.running).toBe(false);
});

test("the provisioning script refuses a value that could leave its shell quoting", () => {
  expect(() => provisionScript({ dns: ["1.1.1.1;reboot"], guestOs: "macos", secretBearing: false })).toThrow(
    'Refused guest value for dns: "1.1.1.1;reboot"',
  );
  expect(() => tartGuestFiles({ ...tartGuestLayout("linux", false), runDir: "/run'; reboot; '" })).toThrow(
    "Refused guest value for HYDRA_RUN_DIR",
  );
});

test("a golden build refuses an unpinned base and deletes a candidate newer than the host", async () => {
  const { build, home, tool } = setup({ guestVersion: "28.0" });

  const unpinned = await failure(build(false, { base: "ghcr.io/acme/macos-base:latest" }));
  expect((unpinned as ImageBuildError)._tag).toBe("ImageBuildError");
  expect(tool.calls()).toEqual([]);

  const newer = await failure(build(false));
  expect(newer.message).toContain("must not be newer than the host's 27.2.1");
  expect(readdirSync(join(tool.store, "vms"))).toEqual([]);
  expect(readGoldens(home)).toEqual([]);
});

test("promotion checks the hashes, needs the owner's approval for secret-bearing goldens and keeps one promoted", async () => {
  const { build, home, tool } = setup();
  const first = await build(false);
  const second = await build(false);
  const secret = await build(true);

  await promoteGolden({ home, name: first.name, store: tool.store });
  await promoteGolden({ home, name: second.name, store: tool.store });
  expect(promotedGolden(home, "macos", "general")?.name).toBe(second.name);
  expect(readGoldens(home).find((record) => record.name === first.name)?.status).toBe("previous");

  const unapproved = await failure(promoteGolden({ home, name: secret.name, store: tool.store }));
  expect((unapproved as GoldenError).reason).toBe("approval");
  const wrong = await failure(promoteGolden({ approve: "0".repeat(64), home, name: secret.name, store: tool.store }));
  expect((wrong as GoldenError).reason).toBe("approval");
  expect(promotedGolden(home, "macos", "secret")).toBeUndefined();

  writeFileSync(join(tool.store, "vms", secret.name, "disk.img"), "changed");
  const changed = await failure(
    promoteGolden({ approve: secret.sha256.disk, home, name: secret.name, store: tool.store }),
  );
  expect((changed as GoldenError).reason).toBe("integrity");

  writeFileSync(join(tool.store, "vms", secret.name, "disk.img"), `disk of ${secret.name}`);
  const approved = await promoteGolden({ approve: secret.sha256.disk, home, name: secret.name, store: tool.store });
  expect(approved.status).toBe("promoted");
  expect(promotedGolden(home, "macos", "secret")?.name).toBe(secret.name);
});

test("serve re-checks a golden before cloning it, hourly when secret-bearing and daily otherwise, and keeps refusing a changed one", async () => {
  const { build, home, tool } = setup();
  const general = await build(false);
  const secret = await build(true);
  const unapproved = await build(true);
  await promoteGolden({ approve: secret.sha256.disk, home, name: secret.name, store: tool.store });
  let clock = Date.parse("2026-01-05T08:00:00Z");
  const check = goldenChecker(home, tool.store, () => clock);
  const disk = (name: string) => join(tool.store, "vms", name, "disk.img");
  const reason = async (promise: Promise<void>) => ((await failure(promise)) as TartError).reason;

  await check(general.name, false);
  await check(secret.name, true);
  expect(await reason(check(unapproved.name, true))).toBe("refused-config");

  writeFileSync(disk(general.name), "changed");
  writeFileSync(disk(secret.name), "changed");
  clock += GOLDEN_CHECK_MS.secret - 1;
  await check(general.name, false);
  await check(secret.name, true);
  clock += 1;
  expect(await reason(check(secret.name, true))).toBe("refused-config");
  await check(general.name, false);
  clock += GOLDEN_CHECK_MS.general;
  expect(await reason(check(general.name, false))).toBe("refused-config");

  writeFileSync(disk(secret.name), `disk of ${secret.name}`);
  expect(await reason(check(secret.name, true))).toBe("refused-config");
});

test("golden records another user could write are ignored", () => {
  const home = mkdtempSync(join(tmpdir(), "hydra-golden-home-"));
  roots.push(home);
  mkdirSync(join(home, "goldens"), { mode: 0o777 });
  writeFileSync(join(home, "goldens", "golden-macos-general-0a1b2c3d4e5f.json"), "{}");
  expect(readGoldens(home)).toEqual([]);
  expect(existsSync(join(home, "goldens"))).toBe(true);
});
