import { afterEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ImageRecord } from "../src/images/linux-oci";
import { imageRecordPath } from "../src/images/linux-oci";
import {
  applyPrune,
  clearServingImages,
  imageRemover,
  PruneError,
  planPrune,
  readServingImages,
  SLOT_LOGS_DIR,
  servingPath,
  startServing,
  stopServing,
  writeServingImages,
} from "../src/prune";

const NOW = Date.parse("2026-03-01T12:00:00.000Z");
const DAY_MS = 24 * 60 * 60 * 1000;
const PRIVATE_FILE = 0o600;
const OPEN_FILE = 0o666;
const EXECUTABLE = 0o755;
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function tempHome(): string {
  const root = mkdtempSync(join(tmpdir(), "hydra-prune-"));
  roots.push(root);
  return root;
}

function image(home: string, hex: string, daysAgo: number, overrides: Partial<ImageRecord> = {}): ImageRecord {
  const digest = `sha256:${hex.repeat(64)}`;
  const docker = overrides.variant === "docker" ? "-docker" : "";
  const record: ImageRecord = {
    arch: "arm64",
    builder: "container",
    builtAt: new Date(NOW - daysAgo * DAY_MS).toISOString(),
    digest,
    kind: "linux",
    reference: `localhost/hydra/runner-linux${docker}@${digest}`,
    runner: "2.338.2",
    tag: `localhost/hydra/runner-linux${docker}:2.338.2-arm64`,
    variant: "plain",
    ...overrides,
  };
  mkdirSync(join(home, "images"), { recursive: true });
  writeFileSync(imageRecordPath(home, record.digest), JSON.stringify(record), { mode: PRIVATE_FILE });
  return record;
}

function slotLog(home: string, name: string, daysAgo: number, content = "runner log\n"): string {
  const directory = join(home, SLOT_LOGS_DIR);
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const path = join(directory, name);
  writeFileSync(path, content, { mode: PRIVATE_FILE });
  const at = new Date(NOW - daysAgo * DAY_MS);
  utimesSync(path, at, at);
  return path;
}

describe("planPrune", () => {
  test("keeps the two newest images of each builder, architecture and variant and lists the rest", () => {
    const home = tempHome();
    const oldest = image(home, "1", 30);
    const previous = image(home, "2", 20);
    const current = image(home, "3", 10);
    const docker = image(home, "4", 40, { variant: "docker" });
    const amd64 = image(home, "5", 50, { arch: "amd64", tag: "localhost/hydra/runner-linux:2.338.2-amd64" });

    const plan = planPrune({ fleet: "acme", home, now: NOW, serving: [] });

    expect(plan.images.map((entry) => entry.record.reference)).toEqual([oldest.reference]);
    expect(plan.kept).toEqual([
      { reason: "current", record: current },
      { reason: "previous", record: previous },
      { reason: "current", record: docker },
      { reason: "current", record: amd64 },
    ]);
    expect(plan.notes).toEqual([]);
  });

  test("keeps an older image that hydra serve starts guests from", () => {
    const home = tempHome();
    const serving = image(home, "1", 30);
    const other = image(home, "6", 25);
    image(home, "2", 20);
    image(home, "3", 10);

    const plan = planPrune({ fleet: "acme", home, now: NOW, serving: [serving.reference] });

    expect(plan.images.map((entry) => entry.record.reference)).toEqual([other.reference]);
    expect(plan.kept).toContainEqual({ reason: "serving", record: serving });
  });

  test("keeps every image when the images hydra serve uses cannot be read", () => {
    const home = tempHome();
    const oldest = image(home, "1", 30);
    image(home, "2", 20);
    image(home, "3", 10);

    const plan = planPrune({ fleet: "acme", home, now: NOW, serving: undefined });

    expect(plan.images).toEqual([]);
    expect(plan.kept).toContainEqual({ reason: "serving-unknown", record: oldest });
    expect(plan.notes).toEqual(["The images hydra serve uses could not be read, so every image is kept"]);
  });

  test("never lists an image Hydra did not build or a record it cannot trust", () => {
    const home = tempHome();
    const digest = `sha256:${"7".repeat(64)}`;
    image(home, "7", 90, { reference: `docker.io/library/ubuntu@${digest}`, tag: "docker.io/library/ubuntu:24.04" });
    const open = image(home, "8", 80);
    chmodSync(imageRecordPath(home, open.digest), OPEN_FILE);
    writeFileSync(join(home, "images", "notes.json"), "{}", { mode: PRIVATE_FILE });
    image(home, "2", 20);
    image(home, "3", 10);

    const plan = planPrune({ fleet: "acme", home, now: NOW, serving: [] });

    expect(plan.images).toEqual([]);
    expect(plan.kept.map((entry) => entry.reason)).toEqual(["current", "previous"]);
  });

  test("lists this fleet's slot logs older than 14 days and nothing else in the directory", () => {
    const home = tempHome();
    const old = slotLog(home, "hydra-acme-linux-a1b2c3.log", 15, "x".repeat(2048));
    slotLog(home, "hydra-acme-linux-d4e5f6.log", 13);
    slotLog(home, "hydra-zeta-linux-a1b2c3.log", 30);
    slotLog(home, "notes.log", 30);
    slotLog(home, "hydra-acme-linux-a1b2c3.txt", 30);
    const target = slotLog(home, "hydra-acme-linux-zzzzzz.log", 1);
    symlinkSync(target, join(home, SLOT_LOGS_DIR, "hydra-acme-linux-yyyyyy.log"));
    mkdirSync(join(home, SLOT_LOGS_DIR, "hydra-acme-linux-xxxxxx.log"));

    const plan = planPrune({ fleet: "acme", home, now: NOW, serving: [] });

    expect(plan.logs).toEqual([
      { bytes: 2048, modifiedAt: NOW - 15 * DAY_MS, name: "hydra-acme-linux-a1b2c3.log", path: old },
    ]);
  });

  test("prunes no slot log without a fleet or from a directory others can write", () => {
    const home = tempHome();
    slotLog(home, "hydra-acme-linux-a1b2c3.log", 30);

    expect(planPrune({ fleet: undefined, home, now: NOW, serving: [] }).logs).toEqual([]);

    chmodSync(join(home, SLOT_LOGS_DIR), 0o777);
    const plan = planPrune({ fleet: "acme", home, now: NOW, serving: [] });
    expect(plan.logs).toEqual([]);
    expect(plan.notes[0]).toContain("is not a directory that only this user can write");
  });
});

describe("applyPrune", () => {
  test("removes an image's record only after its image is deleted, and every listed slot log", async () => {
    const home = tempHome();
    const gone = image(home, "1", 40);
    const stuck = image(home, "6", 30);
    image(home, "2", 20);
    image(home, "3", 10);
    const log = slotLog(home, "hydra-acme-linux-a1b2c3.log", 20, "y".repeat(100));
    const deleted: string[] = [];

    const result = await applyPrune(planPrune({ fleet: "acme", home, now: NOW, serving: [] }), async (record) => {
      if (record.reference === stuck.reference) throw new PruneError("delete the image", record.reference, "in use");
      deleted.push(record.reference);
    });

    expect(deleted).toEqual([gone.reference]);
    expect(result).toEqual({
      failed: [{ detail: `Could not delete the image ${stuck.reference}: in use`, item: stuck.reference }],
      freedBytes: 100,
      images: [gone.reference],
      logs: ["hydra-acme-linux-a1b2c3.log"],
    });
    expect(existsSync(imageRecordPath(home, gone.digest))).toBe(false);
    expect(existsSync(imageRecordPath(home, stuck.digest))).toBe(true);
    expect(existsSync(log)).toBe(false);
  });

  test("stops between items once its signal aborts, keeping the records of images it did not reach", async () => {
    const home = tempHome();
    const older = image(home, "1", 40);
    const newer = image(home, "6", 30);
    image(home, "2", 20);
    image(home, "3", 10);
    const log = slotLog(home, "hydra-acme-linux-a1b2c3.log", 20);
    const stopping = new AbortController();
    const deleted: string[] = [];

    const result = await applyPrune(
      planPrune({ fleet: "acme", home, now: NOW, serving: [] }),
      async (record) => {
        deleted.push(record.reference);
        stopping.abort();
      },
      stopping.signal,
    );

    expect(deleted).toEqual([newer.reference]);
    expect(result).toEqual({ failed: [], freedBytes: 0, images: [newer.reference], logs: [] });
    expect(existsSync(imageRecordPath(home, older.digest))).toBe(true);
    expect(existsSync(log)).toBe(true);
  });
});

describe("imageRemover", () => {
  function shim(root: string, name: string, exitCode: number): { binary: string; calls: string } {
    const binary = join(root, name);
    const calls = join(root, `${name}.calls`);
    writeFileSync(
      binary,
      `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\n[ ${exitCode} -eq 0 ] || echo "Error: image is in use" >&2\nexit ${exitCode}\n`,
      { mode: EXECUTABLE },
    );
    return { binary, calls };
  }

  test("deletes by the digest-pinned reference with the tool that built the image", async () => {
    const home = tempHome();
    const container = shim(home, "container", 0);
    const podman = shim(home, "podman", 0);
    const remove = imageRemover({ binaries: { container: container.binary, podman: podman.binary } });
    const built = image(home, "1", 1);
    const pulled = image(home, "2", 1, { builder: "podman" });

    await remove(built);
    await remove(pulled);

    expect(readFileSync(container.calls, "utf8")).toBe(`image delete ${built.reference}\n`);
    expect(readFileSync(podman.calls, "utf8")).toBe(`image rm ${pulled.reference}\n`);
  });

  test("reports the tool's exit code and error when it refuses", async () => {
    const home = tempHome();
    const container = shim(home, "container", 1);
    const record = image(home, "1", 1);

    const failure = imageRemover({ binaries: { container: container.binary } })(record);

    await expect(failure).rejects.toBeInstanceOf(PruneError);
    await expect(failure).rejects.toThrow(
      `Could not delete the image ${record.reference}: container exited with code 1: Error: image is in use`,
    );
  });

  test("stops a tool that does not finish within its timeout", async () => {
    const home = tempHome();
    const binary = join(home, "container");
    writeFileSync(binary, "#!/bin/sh\nexec sleep 30\n", { mode: EXECUTABLE });
    const record = image(home, "1", 1);

    const failure = imageRemover({ binaries: { container: binary }, timeoutMs: 200 })(record);

    await expect(failure).rejects.toThrow(
      `Could not delete the image ${record.reference}: container did not finish within 0.2 s`,
    );
  });

  test("reports a tool that cannot start", async () => {
    const home = tempHome();
    const record = image(home, "1", 1);

    const failure = imageRemover({ binaries: { container: join(home, "missing") } })(record);

    await expect(failure).rejects.toBeInstanceOf(PruneError);
    await expect(failure).rejects.toThrow(`Could not delete the image ${record.reference}: container could not start`);
  });
});

describe("serving images", () => {
  test("records the images hydra serve uses and reads them back until cleared", () => {
    const home = tempHome();
    expect(readServingImages(home)).toEqual([]);

    writeServingImages(home, ["b", "a", "b"], new Date(NOW));

    expect(JSON.parse(readFileSync(servingPath(home), "utf8"))).toEqual({
      images: ["a", "b"],
      startedAt: new Date(NOW).toISOString(),
    });
    expect(readServingImages(home)).toEqual(["a", "b"]);
    clearServingImages(home);
    expect(readServingImages(home)).toEqual([]);
  });

  test("carries the images of an earlier serve over while its guests still run, and keeps the file for them", () => {
    const home = tempHome();
    writeServingImages(home, ["old"]);

    expect(startServing(home, ["new"], true, new Date(NOW))).toEqual(["new", "old"]);
    expect(readServingImages(home)).toEqual(["new", "old"]);
    stopServing(home, true);
    expect(readServingImages(home)).toEqual(["new", "old"]);

    expect(startServing(home, ["new"], false)).toEqual(["new"]);
    expect(readServingImages(home)).toEqual(["new"]);
    stopServing(home, false);
    expect(existsSync(servingPath(home))).toBe(false);
  });

  test("keeps every image when the images of an earlier serve with running guests cannot be read", () => {
    const home = tempHome();
    writeFileSync(servingPath(home), "not json", { mode: PRIVATE_FILE });

    const serving = startServing(home, ["new"], true);
    image(home, "1", 40);
    image(home, "2", 20);
    image(home, "3", 10);

    expect(serving).toBeUndefined();
    expect(readFileSync(servingPath(home), "utf8")).toBe("not json");
    expect(planPrune({ fleet: "acme", home, now: NOW, serving }).images).toEqual([]);
  });

  test("reads nothing it cannot trust", () => {
    const home = tempHome();
    writeFileSync(servingPath(home), "not json", { mode: PRIVATE_FILE });
    expect(readServingImages(home)).toBeUndefined();

    writeServingImages(home, ["a"]);
    chmodSync(servingPath(home), OPEN_FILE);
    expect(readServingImages(home)).toBeUndefined();
  });
});
