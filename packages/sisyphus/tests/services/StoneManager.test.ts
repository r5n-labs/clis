import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { ConfigManager, Exit } from "@r5n/cli-core";
import { tempDirectoryFactory } from "@r5n/cli-core/testing";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import { BumpType, Stone } from "../../src/domain";
import { StoneManager } from "../../src/services/StoneManager";
import type { SisyphusConfig } from "../../src/types";

const createRoot = tempDirectoryFactory("sisyphus-stones-");

describe("StoneManager safe IDs", () => {
  let manager: StoneManager;
  let root: string;
  let stonesDir: string;

  beforeEach(() => {
    root = createRoot();
    stonesDir = join(root, ".sisyphus/stones");
    mkdirSync(stonesDir, { recursive: true });
    process.chdir(root);
    const config = new ConfigManager<SisyphusConfig>(join(root, ".sisyphus/config.json"), SISYPHUS_DEFAULT_CONFIG);
    manager = new StoneManager(config);
  });

  test("list rejects unsafe filename-derived IDs before loading files", async () => {
    writeFileSync(join(stonesDir, "...json"), "{}\n");

    const error = await manager.list().then(
      () => null,
      (cause: unknown) => cause,
    );
    if (!(error instanceof Exit)) throw new Error("Expected an Exit error for the junk stone file");
    expect(error.message).toContain('Invalid stone ID ".."');
    expect(error.message).toContain("...json");
    expect(error.message).toContain(".sisyphus/stones");
    expect(error.hint).toContain("Remove or rename the file");
  });

  test("get rejects traversal IDs without reading outside the stones directory", async () => {
    const outsideFile = join(root, ".sisyphus/outside.json");
    writeFileSync(outsideFile, '{"id":"outside","message":"outside"}\n');

    await expect(manager.get("../outside")).rejects.toThrow("Invalid stone ID");
    expect(readFileSync(outsideFile, "utf-8")).toContain("outside");
  });

  test("delete rejects traversal IDs without deleting outside files", async () => {
    const outsideFile = join(root, ".sisyphus/outside.json");
    writeFileSync(outsideFile, '{"id":"outside","message":"outside"}\n');

    await expect(manager.delete("../outside")).rejects.toThrow("Invalid stone ID");
    expect(existsSync(outsideFile)).toBe(true);
  });

  test("get names the stone file path when JSON parsing fails", async () => {
    writeFileSync(join(stonesDir, "0001-broken.json"), "{not json\n");

    const error = await manager.get("0001-broken").then(
      () => null,
      (cause: unknown) => cause,
    );
    if (!(error instanceof Exit)) throw new Error("Expected an Exit error for the corrupt stone file");
    expect(error.message).toContain("Failed to parse stone file");
    expect(error.message).toContain(".sisyphus/stones");
    expect(error.message).toContain("0001-broken.json");
    expect(error.hint).toBe("Remove or fix the file");
  });

  test("released stone parse failures name the archived file when IDs are pinned", async () => {
    const timestamp = "2026-07-21T12-34-56-789Z";
    const archive = join(root, ".sisyphus/released", timestamp);
    mkdirSync(archive, { recursive: true });
    writeFileSync(join(archive, "0001-safe.json"), "{broken\n");

    const error = await manager.getReleasedStones(timestamp, ["0001-safe"]).then(
      () => null,
      (cause: unknown) => cause,
    );
    if (!(error instanceof Exit)) throw new Error("Expected an Exit error for the corrupt archived stone file");
    expect(error.message).toContain("Failed to parse stone file");
    expect(error.message).toContain(join(".sisyphus/released", timestamp, "0001-safe.json"));
    expect(error.hint).toBe("Remove or fix the file");
  });

  test("requires loaded JSON IDs to match the filename-derived ID", async () => {
    writeFileSync(join(stonesDir, "0001-safe.json"), '{"id":"0002-other","message":"mismatch"}\n');

    await expect(manager.get("0001-safe")).rejects.toThrow(
      'Stone file ID mismatch: expected "0001-safe", found "0002-other"',
    );
    await expect(manager.list()).rejects.toThrow("Stone file ID mismatch");
    await expect(manager.get("0001-safe")).rejects.toBeInstanceOf(Exit);
  });

  test("rejects a stone file that holds JSON null with the file path", async () => {
    writeFileSync(join(stonesDir, "0001-null.json"), "null\n");

    const error = await manager.get("0001-null").catch((cause: unknown) => cause);
    if (!(error instanceof Exit)) throw new Error("Expected an Exit error for a null stone file");
    expect(error.message).toContain("0001-null.json");
  });

  test("rejects a stone whose commits lack package lists before analysis reads them", async () => {
    writeFileSync(
      join(stonesDir, "0001-partial.json"),
      JSON.stringify({
        commits: [{ hash: "abc1234", message: "x", subject: "fix: x", type: "fix" }],
        id: "0001-partial",
        message: "Bug fixes",
        patch: ["@fixture/foo"],
      }),
    );

    const error = await manager.getTrackedCommitPackages().catch((cause: unknown) => cause);
    if (!(error instanceof Exit)) throw new Error("Expected an Exit error for malformed stone commits");
    expect(error.message).toBe("Invalid commits in stone 0001-partial");
  });

  test("rejects traversal-shaped released timestamps", async () => {
    await expect(manager.getReleasedStones("../../outside")).rejects.toThrow("Invalid released stone timestamp");
  });

  test("tracked commit packages merge coverage per hash across pending stones", async () => {
    const commit = {
      hash: "abc1234",
      message: "update both",
      packages: ["@fixture/foo"],
      subject: "fix: update both",
      type: "fix",
    };
    await manager.save(
      Stone.fromJson({ commits: [commit], id: "0001-aaaa1111", message: "Bug fixes", patch: ["@fixture/foo"] }),
    );
    await manager.save(
      Stone.fromJson({
        commits: [{ ...commit, packages: ["@fixture/bar"] }],
        id: "0002-bbbb2222",
        message: "Bug fixes",
        patch: ["@fixture/bar"],
      }),
    );

    const tracked = await manager.getTrackedCommitPackages();
    expect(tracked.size).toBe(1);
    expect([...(tracked.get("abc1234") ?? [])].sort()).toEqual(["@fixture/bar", "@fixture/foo"]);
  });

  test("requires archived stones to match the exact currentRelease IDs", async () => {
    const timestamp = "2026-07-21T12-34-56-789Z";
    const archive = join(root, ".sisyphus/released", timestamp);
    mkdirSync(archive, { recursive: true });
    writeFileSync(join(archive, "0001-safe.json"), '{"id":"0001-safe","message":"safe"}\n');
    writeFileSync(join(archive, "0002-extra.json"), '{"id":"0002-extra","message":"extra"}\n');

    await expect(manager.getReleasedStones(timestamp, ["0001-safe"])).rejects.toThrow("does not match currentRelease");
  });
});

describe("StoneManager storage", () => {
  let root: string;
  let configPath: string;
  let manager: StoneManager;

  beforeEach(() => {
    root = createRoot();
    configPath = join(root, ".sisyphus/config.json");
    process.chdir(root);
    const config = new ConfigManager<SisyphusConfig>(configPath, SISYPHUS_DEFAULT_CONFIG);
    config.save();
    manager = new StoneManager(config);
  });

  test("listing a repository without a stones directory reads nothing and creates nothing", async () => {
    await expect(manager.list()).resolves.toEqual([]);
    await expect(manager.listIds()).resolves.toEqual([]);
    expect(existsSync(join(root, ".sisyphus/stones"))).toBe(false);

    await manager.create({ message: "Bug fixes", patch: ["@fixture/foo"] });
    expect(await manager.listIds()).toHaveLength(1);
  });

  test("creating, deleting and archiving stones leaves the tracked config untouched", async () => {
    const before = readFileSync(configPath);

    const first = await manager.create({ message: "Bug fixes", patch: ["@fixture/foo"] });
    const second = await manager.create({ message: "Features", minor: ["@fixture/bar"] });
    expect(readFileSync(configPath).equals(before)).toBe(true);

    await manager.delete(first.id);
    await manager.archive([second]);
    expect(readFileSync(configPath).equals(before)).toBe(true);
  });

  test("deleting a stone that is already gone is not an error", async () => {
    await expect(manager.delete("0001-gone")).resolves.toBeUndefined();
  });

  test.each([
    {
      name: "a directory sits where the stone file should be",
      obstruct: () => mkdirSync(join(root, ".sisyphus/stones/0001-safe.json"), { recursive: true }),
    },
    {
      name: "a file sits where the stones directory should be",
      obstruct: () => writeFileSync(join(root, ".sisyphus/stones"), ""),
    },
  ])("delete passes the unlink error through when $name", async ({ obstruct }) => {
    obstruct();
    const { code } = await unlink(join(root, ".sisyphus/stones/0001-safe.json")).catch((error) => error);

    await expect(manager.delete("0001-safe")).rejects.toMatchObject({ code, syscall: "unlink" });
  });
});

describe("StoneManager archive", () => {
  let manager: StoneManager;
  let root: string;

  beforeEach(() => {
    root = createRoot();
    mkdirSync(join(root, ".sisyphus/stones"), { recursive: true });
    process.chdir(root);
    const config = new ConfigManager<SisyphusConfig>(join(root, ".sisyphus/config.json"), SISYPHUS_DEFAULT_CONFIG);
    manager = new StoneManager(config);
  });

  test("archives the planned stone rather than the bytes left on disk", async () => {
    const pending = Stone.fromJson({
      dependency: ["@internal/playground"],
      id: "0001-abcdabcd",
      message: "fix: x",
      patch: ["@app/core"],
    });
    await manager.save(pending);

    const planned = pending.withPackages(BumpType.Dependency, []);
    const timestamp = await manager.archive([planned]);
    const [archived] = await manager.getReleasedStones(timestamp, [planned.id]);

    expect(archived?.toJson()).toEqual(planned.toJson());
    expect(archived?.allPackages).toEqual(["@app/core"]);
    expect(existsSync(join(root, ".sisyphus/stones/0001-abcdabcd.json"))).toBe(false);
  });
});
