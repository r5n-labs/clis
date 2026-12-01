import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { PruneReport } from "../src/commands/prune";
import type { ImageRecord } from "../src/images/linux-oci";
import { imageRecordPath } from "../src/images/linux-oci";
import { SLOT_LOGS_DIR, writeServingImages } from "../src/prune";

const CLI_PATH = resolve(import.meta.dir, "../src/cli.ts");
const DAY_MS = 24 * 60 * 60 * 1000;
const PRIVATE_FILE = 0o600;
const EXECUTABLE = 0o755;
const SUCCESS = 0;
const FAILURE = 1;
const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function fixture(containerExit = 0) {
  const root = mkdtempSync(join(tmpdir(), "hydra-prune-command-"));
  roots.push(root);
  const bin = join(root, "bin");
  const home = join(root, "home");
  const calls = join(root, "container.calls");
  mkdirSync(bin);
  mkdirSync(home);
  writeFileSync(join(home, "config.json"), JSON.stringify({ fleet: { id: "acme" }, profiles: {} }));
  writeFileSync(
    join(bin, "container"),
    `#!/bin/sh\nprintf '%s\\n' "$*" >> '${calls}'\n[ ${containerExit} -eq 0 ] || echo "Error: image is in use" >&2\nexit ${containerExit}\n`,
    { mode: EXECUTABLE },
  );
  return { bin, calls, home, root };
}

function image(home: string, hex: string, daysAgo: number): ImageRecord {
  const digest = `sha256:${hex.repeat(64)}`;
  const record: ImageRecord = {
    arch: "arm64",
    builder: "container",
    builtAt: new Date(Date.now() - daysAgo * DAY_MS).toISOString(),
    digest,
    kind: "linux",
    reference: `localhost/hydra/runner-linux@${digest}`,
    runner: "2.338.2",
    tag: "localhost/hydra/runner-linux:2.338.2-arm64",
    variant: "plain",
  };
  mkdirSync(join(home, "images"), { recursive: true });
  writeFileSync(imageRecordPath(home, digest), JSON.stringify(record), { mode: PRIVATE_FILE });
  return record;
}

function slotLog(home: string, name: string, daysAgo: number): string {
  const directory = join(home, SLOT_LOGS_DIR);
  mkdirSync(directory, { mode: 0o700, recursive: true });
  const path = join(directory, name);
  writeFileSync(path, "runner log\n", { mode: PRIVATE_FILE });
  const at = new Date(Date.now() - daysAgo * DAY_MS);
  utimesSync(path, at, at);
  return path;
}

async function hydra(f: ReturnType<typeof fixture>, argv: readonly string[]) {
  const proc = Bun.spawn([process.execPath, CLI_PATH, ...argv], {
    cwd: f.root,
    env: {
      ...process.env,
      HOME: join(f.root, "user"),
      HYDRA_HOME: f.home,
      NO_COLOR: "1",
      PATH: `${f.bin}:/usr/bin:/bin`,
    },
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

function calls(f: ReturnType<typeof fixture>): string[] {
  return existsSync(f.calls) ? readFileSync(f.calls, "utf8").trim().split("\n") : [];
}

test("prune lists what it would remove, as text or one JSON document, and removes nothing without --yes", async () => {
  const f = fixture();
  const oldest = image(f.home, "1", 30);
  const current = image(f.home, "3", 10);
  const previous = image(f.home, "2", 20);
  const log = slotLog(f.home, "hydra-acme-linux-a1b2c3.log", 20);

  const { exitCode, output } = await hydra(f, ["prune"]);
  const json = await hydra(f, ["prune", "--json"]);

  expect(exitCode).toBe(SUCCESS);
  expect(output).toContain(`image ${oldest.reference} (plain, arm64, built ${oldest.builtAt})`);
  expect(output).toContain("slot log hydra-acme-linux-a1b2c3.log (11 B, 20 days old)");
  expect(output).toContain(`keeps ${current.reference}: the newest of its kind`);
  expect(output).toContain("Nothing was removed. Run hydra prune --yes to remove what is listed.");
  expect(json.exitCode).toBe(SUCCESS);
  const report = JSON.parse(json.stdout) as PruneReport;
  expect(report).toEqual({
    images: [{ path: imageRecordPath(f.home, oldest.digest), record: oldest }],
    kept: [
      { reason: "current", record: current },
      { reason: "previous", record: previous },
    ],
    logs: [{ bytes: 11, modifiedAt: expect.any(String), name: "hydra-acme-linux-a1b2c3.log", path: log }],
    notes: [],
  });
  expect(Date.now() - Date.parse(report.logs[0]?.modifiedAt ?? "")).toBeGreaterThan(19 * DAY_MS);
  expect(calls(f)).toEqual([]);
  expect(existsSync(imageRecordPath(f.home, oldest.digest))).toBe(true);
  expect(existsSync(log)).toBe(true);
});

test("prune --yes deletes the listed image by digest, then its record, and the old slot logs", async () => {
  const f = fixture();
  const oldest = image(f.home, "1", 30);
  const serving = image(f.home, "4", 25);
  image(f.home, "2", 20);
  image(f.home, "3", 10);
  const log = slotLog(f.home, "hydra-acme-linux-a1b2c3.log", 20);
  writeServingImages(f.home, [serving.reference]);

  const { exitCode, output } = await hydra(f, ["prune", "--yes"]);

  expect(exitCode).toBe(SUCCESS);
  expect(output).toContain(`keeps ${serving.reference}: hydra serve starts guests from it`);
  expect(output).toContain("Removed 1 image and 1 slot log, freeing 11 B of logs");
  expect(calls(f)).toEqual([`image delete ${oldest.reference}`]);
  expect(existsSync(imageRecordPath(f.home, oldest.digest))).toBe(false);
  expect(existsSync(imageRecordPath(f.home, serving.digest))).toBe(true);
  expect(existsSync(log)).toBe(false);
});

test("prune --yes keeps the record of an image the tool would not delete and exits with code 1, also in JSON", async () => {
  const f = fixture(FAILURE);
  const oldest = image(f.home, "1", 30);
  image(f.home, "2", 20);
  image(f.home, "3", 10);

  const { exitCode, output } = await hydra(f, ["prune", "--yes"]);
  const json = await hydra(f, ["prune", "--yes", "--json"]);

  expect(exitCode).toBe(FAILURE);
  expect(output).toContain("container exited with code 1: Error: image is in use");
  expect(output).toContain("Could not prune 1 of 1 items");
  expect(existsSync(imageRecordPath(f.home, oldest.digest))).toBe(true);
  expect(json.exitCode).toBe(FAILURE);
  expect((JSON.parse(json.stdout) as PruneReport).removed).toEqual({
    failed: [
      {
        detail: `Could not delete the image ${oldest.reference}: container exited with code 1: Error: image is in use`,
        item: oldest.reference,
      },
    ],
    freedBytes: 0,
    images: [],
    logs: [],
  });
  expect(json.stderr).toContain("Could not prune 1 of 1 items");
  expect(calls(f)).toEqual([`image delete ${oldest.reference}`, `image delete ${oldest.reference}`]);
});
