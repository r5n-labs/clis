import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { withFileLock } from "../../src/util/file-lock";

const CONFIG_WRITER = `${import.meta.dir}/../fixtures/config-writer.ts`;
const LONG_AGO = new Date(0);
const WRITER_START_MS = 400;
const roots: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "core-lock-"));
  roots.push(root);
  const path = join(root, "config.json");
  return { lock: `${path}.lock`, path };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

test("a holder that lost its lock leaves its successor's lock in place", () => {
  const { lock, path } = fixture();

  withFileLock(path, () => writeFileSync(lock, "successor"));

  expect(readFileSync(lock, "utf8")).toBe("successor");
});

test("waits while another process is taking over a stale lock", async () => {
  const { lock, path } = fixture();
  writeFileSync(lock, "dead");
  utimesSync(lock, LONG_AGO, LONG_AGO);
  writeFileSync(`${lock}.break`, "breaking");

  const writer = Bun.spawn([process.execPath, CONFIG_WRITER, path, "w", "1"], { stderr: "pipe" });
  await Bun.sleep(WRITER_START_MS);
  expect(existsSync(path)).toBe(false);
  expect(readFileSync(lock, "utf8")).toBe("dead");

  rmSync(`${lock}.break`);
  expect(await writer.exited).toBe(0);
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual({ "w-0": 0 });
});
