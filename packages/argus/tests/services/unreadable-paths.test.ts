import { expect, test } from "bun:test";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cli, fixture } from "../helpers";

const UNREADABLE_MODE = 0o000;
const RESTORED_FILE_MODE = 0o600;
const RESTORED_DIRECTORY_MODE = 0o700;
async function whileUnreadable(path: string, mode: number, check: () => Promise<void>): Promise<void> {
  chmodSync(path, UNREADABLE_MODE);
  try {
    await check();
  } finally {
    chmodSync(path, mode);
  }
}

async function project() {
  const f = fixture();
  f.write("example.gd", "func value():\n    return 1\n");
  expect((await cli(f.loaded.root, ["init", "--config", f.loaded.path])).code).toBe(0);
  return f;
}

test("an unreadable directory fails with its path and an exclude hint instead of a raw error", async () => {
  const f = await project();
  const data = join(f.loaded.root, "data");
  mkdirSync(data);
  await whileUnreadable(data, RESTORED_DIRECTORY_MODE, async () => {
    const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "UnreadableDirectory",
      message: "Cannot read project directory: data",
      hint: 'Fix its permissions or add "data" to exclude',
    });
  });
});

test("an unreadable selected source fails with its path", async () => {
  const f = await project();
  await whileUnreadable(join(f.loaded.root, "example.gd"), RESTORED_FILE_MODE, async () => {
    const result = await cli(f.loaded.root, ["run", "--dry-run", "--config", f.loaded.path, "--json"]);
    expect(result.code).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({
      _tag: "UnreadableFile",
      message: "Cannot read project file: example.gd",
    });
  });
});

test("an unreadable unselected file is left out of the snapshot manifest instead of failing report create", async () => {
  const f = await project();
  const asset = join(f.loaded.root, "asset.bin");
  writeFileSync(asset, "binary payload");
  await whileUnreadable(asset, RESTORED_FILE_MODE, async () => {
    const created = await cli(f.loaded.root, ["report", "create", "--config", f.loaded.path, "--json"]);
    expect(created.code).toBe(0);
    expect(JSON.parse(created.stdout).snapshotId).toMatch(/^[a-f0-9]{64}$/);
  });
});
