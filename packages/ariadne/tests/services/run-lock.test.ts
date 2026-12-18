import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { sha256Hex } from "../../src/domain/hash";
import { stableStringify } from "../../src/domain/json";
import { processSpace } from "../../src/services/process-space";
import { ownedHere, readRunLock, releaseRunLock, takeRunLock } from "../../src/services/run-queue/lock";
import { pathsUnder, type RunPaths } from "../../src/services/run-queue/paths";

type Space = { host: string; processSpace: string | null };
type RawSpace = { boot: string; namespace: string };

const HERE = "a".repeat(64);
const ELSEWHERE = "b".repeat(64);
const HEX_DIGEST = /^[0-9a-f]{64}$/;
const LINUX_BOOT_ID = "/proc/sys/kernel/random/boot_id";
const LINUX_PID_NAMESPACE = "/proc/self/ns/pid";
const DARWIN_SYSCTL = "/usr/sbin/sysctl";
const OLD_LOCK = {
  branch: "ari/integration",
  host: "build-host",
  pid: 4242,
  root: "/work/project",
  run: "20261209T000000000Z",
  start: null,
  startedAt: "2026-12-09T00:00:00.000Z",
  version: 1,
} as const;

let directory = "";
let paths: RunPaths;

beforeEach(() => {
  directory = realpathSync(mkdtempSync(join(tmpdir(), "ari-run-lock-")));
  paths = pathsUnder(join(directory, ".git"), directory);
  mkdirSync(paths.run, { recursive: true });
});

afterEach(() => {
  rmSync(directory, { force: true, recursive: true });
});

function rawSpace(): RawSpace | null {
  if (process.platform === "linux") {
    return { boot: readFileSync(LINUX_BOOT_ID, "utf8").trim(), namespace: readlinkSync(LINUX_PID_NAMESPACE) };
  }
  if (process.platform !== "darwin") return null;
  const result = Bun.spawnSync([DARWIN_SYSCTL, "-n", "kern.bootsessionuuid"], { stderr: "ignore", stdout: "pipe" });
  const boot = result.stdout.toString().trim();
  return result.exitCode === 0 && boot.length > 0 ? { boot, namespace: "" } : null;
}

function writeLock(fields: Record<string, unknown>): void {
  writeFileSync(paths.lock, stableStringify({ ...OLD_LOCK, ...fields }));
}

describe("ownedHere", () => {
  test.each<[string, Space, Space, boolean]>([
    [
      "equal process spaces under a renamed host",
      { host: "old", processSpace: HERE },
      { host: "new", processSpace: HERE },
      true,
    ],
    [
      "equal process spaces on the same host",
      { host: "h", processSpace: HERE },
      { host: "h", processSpace: HERE },
      true,
    ],
    [
      "different process spaces on the same host",
      { host: "h", processSpace: ELSEWHERE },
      { host: "h", processSpace: HERE },
      true,
    ],
    [
      "different process spaces and hosts",
      { host: "o", processSpace: ELSEWHERE },
      { host: "h", processSpace: HERE },
      false,
    ],
    ["a 0.10 lock on the same host", { host: "h", processSpace: null }, { host: "h", processSpace: HERE }, true],
    ["a 0.10 lock of another host", { host: "o", processSpace: null }, { host: "h", processSpace: HERE }, false],
    [
      "no process space here on the same host",
      { host: "h", processSpace: HERE },
      { host: "h", processSpace: null },
      true,
    ],
    [
      "no process space here and another host",
      { host: "o", processSpace: HERE },
      { host: "h", processSpace: null },
      false,
    ],
    [
      "no process space on either side and another host",
      { host: "o", processSpace: null },
      { host: "h", processSpace: null },
      false,
    ],
  ])("judges %s", (_name, lock, here, owned) => {
    expect(ownedHere(lock, here)).toBe(owned);
  });
});

describe("the run lock file", () => {
  test("reads a lock that ari 0.10 wrote, without processSpace, as null", () => {
    writeLock({});

    expect(readRunLock(paths)).toEqual({ ...OLD_LOCK, processSpace: null });
  });

  test("reads a lock with a process space", () => {
    writeLock({ processSpace: HERE });

    expect(readRunLock(paths)?.processSpace).toBe(HERE);
  });

  test.each([
    ["a raw boot id", "0f3e2a1b-raw-boot-id"],
    ["a number", 7],
  ])("refuses a lock whose processSpace is %s", (_name, value) => {
    writeLock({ processSpace: value });

    expect(() => readRunLock(paths)).toThrow(Exit);
  });

  test("records this process space when a run takes it", () => {
    const run = "20261218T000000000Z";
    takeRunLock(paths, {
      branch: "ari/integration",
      pid: process.pid,
      root: directory,
      run,
      start: null,
      startedAt: "2026-12-18T00:00:00.000Z",
    });

    expect(JSON.parse(readFileSync(paths.lock, "utf8")).processSpace).toBe(processSpace());
    releaseRunLock(paths, run);
  });
});

describe("processSpace", () => {
  test("is the sha256 of the fixed prefix with this platform's boot id and pid namespace, or null", () => {
    const value = processSpace();
    const raw = rawSpace();

    expect(processSpace()).toBe(value);
    if (raw === null) {
      expect(value).toBeNull();
      return;
    }
    expect(value).toMatch(HEX_DIGEST);
    expect(value).toBe(sha256Hex(`ari-run-lock\n${raw.boot}\n${raw.namespace}`));
    expect(value).not.toContain(raw.boot);
  });
});
