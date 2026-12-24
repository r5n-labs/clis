import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConfigManager, Exit } from "@r5n/cli-core";
import { git, initRepository } from "@r5n/cli-core/testing";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import { BumpType } from "../../src/domain/BumpType";
import { Package } from "../../src/domain/Package";
import { Stone } from "../../src/domain/Stone";
import { ChangelogGenerator } from "../../src/services/ChangelogGenerator";
import { CommitAnalyzer } from "../../src/services/CommitAnalyzer";
import { collectDependents, orderForRelease } from "../../src/services/dependency-graph";
import { getChangelogFiles } from "../../src/services/release/commit-meta";
import { WorkspaceScanner } from "../../src/services/WorkspaceScanner";
import type { ReleaseUnitConfig, SisyphusConfig } from "../../src/types";
import { createWorkspaceFixture } from "../helpers/workspace";

const LAUNCHER = "@fixture/atlas";
const DARWIN = "@fixture/atlas-darwin-arm64";
const LINUX = "@fixture/atlas-linux-x64";
const DARWIN_FILE = "atlas/npm/atlas-darwin-arm64/package.json";
const LINUX_FILE = "atlas/npm/atlas-linux-x64/package.json";
const LAUNCHER_FILE = "atlas/npm/atlas/package.json";
const UNIT_VERSION = "0.9.0";

const ATLAS_UNIT: ReleaseUnitConfig = {
  members: [DARWIN_FILE, LINUX_FILE, LAUNCHER_FILE],
  prebuilt: { command: ["sh", "atlas/scripts/pack.sh"], tarballs: "atlas/.build/npm/tarballs" },
  root: "atlas",
  versionFiles: [{ path: "atlas/package.blood", pattern: '^\\s*version:\\s*"([^"]+)"' }],
};

const originalCwd = process.cwd();
let root: string | undefined;

afterEach(() => {
  process.chdir(originalCwd);
  if (root) rmSync(root, { force: true, recursive: true });
  root = undefined;
});

function writeJson(base: string, file: string, value: unknown): void {
  mkdirSync(dirname(join(base, file)), { recursive: true });
  writeFileSync(join(base, file), `${JSON.stringify(value, null, 2)}\n`);
}

function writeAtlas(base: string, launcher: Record<string, unknown> = {}): void {
  writeJson(base, DARWIN_FILE, { name: DARWIN, os: ["darwin"], version: UNIT_VERSION });
  writeJson(base, LINUX_FILE, { name: LINUX, os: ["linux"], private: false, version: UNIT_VERSION });
  writeJson(base, LAUNCHER_FILE, {
    name: LAUNCHER,
    optionalDependencies: { [DARWIN]: UNIT_VERSION, [LINUX]: UNIT_VERSION },
    version: UNIT_VERSION,
    ...launcher,
  });
  writeFileSync(join(base, "atlas/package.blood"), `Package {\n    version: "${UNIT_VERSION}"\n}\n`);
  mkdirSync(join(base, "atlas/src"), { recursive: true });
  writeFileSync(join(base, "atlas/src/main.blood"), "fn main() {}\n");
}

function createFixture(): string {
  root = createWorkspaceFixture([
    { name: "@fixture/foo" },
    { dependencies: { [LAUNCHER]: "workspace:*" }, name: "@fixture/uses-atlas" },
  ]);
  writeAtlas(root);
  process.chdir(root);
  return root;
}

function scanUnits(units: Record<string, ReleaseUnitConfig> = { atlas: ATLAS_UNIT }, filter?: string) {
  return WorkspaceScanner.scan({ filter, units });
}

async function scanRefusal(units: Record<string, ReleaseUnitConfig>): Promise<Exit> {
  const error = await scanUnits(units).then(
    () => undefined,
    (failure: unknown) => failure,
  );
  if (error instanceof Exit) return error;
  throw new Error(`Expected an Exit, got ${String(error)}`);
}

async function unitPackage(): Promise<Package> {
  const { packages } = await scanUnits();
  const pkg = packages.get(LAUNCHER);
  if (!pkg) throw new Error("The unit was not discovered");
  return pkg;
}

describe("release unit discovery", () => {
  test("adds one package per unit, named after its launcher, and keeps its members out of the package map", async () => {
    createFixture();

    const { packageNames, packages } = await scanUnits();
    const pkg = packages.get(LAUNCHER);

    expect([...packageNames].sort()).toEqual(["@fixture/atlas", "@fixture/foo", "@fixture/uses-atlas"]);
    expect(packages.has(DARWIN)).toBe(false);
    expect(packages.has(LINUX)).toBe(false);
    expect(pkg?.version).toBe(UNIT_VERSION);
    expect(pkg?.file).toBe(LAUNCHER_FILE);
    expect(pkg?.isPrivate).toBe(false);
    expect(pkg?.directory).toBe("atlas");
    expect(pkg?.workspaceDependencies).toEqual([]);
    expect(pkg?.unit).toEqual({
      id: "atlas",
      members: [
        { file: DARWIN_FILE, isPrivate: false, name: DARWIN },
        { file: LINUX_FILE, isPrivate: false, name: LINUX },
        { file: LAUNCHER_FILE, isPrivate: false, name: LAUNCHER },
      ],
      prebuilt: ATLAS_UNIT.prebuilt,
      root: "atlas",
      versionFiles: ATLAS_UNIT.versionFiles,
    });
    expect(packages.get("@fixture/foo")?.directory).toBe("packages/foo");
  });

  test("takes the launcher's private flag, keeps the unit through bumps and applies the filter to its name", async () => {
    const base = createFixture();
    writeAtlas(base, { private: true });

    const { packageNames, packages } = await scanUnits(undefined, "atlas");
    const bumped = packages.get(LAUNCHER)?.withBump(BumpType.Minor);

    expect([...packageNames].sort()).toEqual(["@fixture/atlas", "@fixture/uses-atlas"]);
    expect(packages.get(LAUNCHER)?.isPrivate).toBe(true);
    expect(bumped?.newVersion).toBe("0.10.0");
    expect(bumped?.unit?.id).toBe("atlas");
    expect(bumped?.withVersions("0.9.0", "0.10.0").directory).toBe("atlas");
  });

  test("leaves the workspace as it was when no unit is configured", async () => {
    createFixture();

    const { packages } = await WorkspaceScanner.scan();

    expect([...packages.keys()].sort()).toEqual(["@fixture/foo", "@fixture/uses-atlas"]);
  });

  test("refuses a member manifest that is missing", async () => {
    createFixture();
    const missing = "atlas/npm/atlas-linux-arm64/package.json";

    const error = await scanRefusal({ atlas: { ...ATLAS_UNIT, members: [missing, LAUNCHER_FILE] } });

    expect(error.message).toBe(`Release unit atlas member ${missing} cannot be read`);
    expect(error.hint).toBe("Fix units.atlas.members in .sisyphus/config.json or the manifest it names");
  });

  test("refuses a member manifest without a version", async () => {
    const base = createFixture();
    writeJson(base, LINUX_FILE, { name: LINUX });

    const error = await scanRefusal({ atlas: ATLAS_UNIT });

    expect(error.message).toBe(
      `Release unit atlas member ${LINUX_FILE} needs a string name and version and a boolean private`,
    );
  });

  test("refuses a member whose name is a workspace package", async () => {
    const base = createFixture();
    writeJson(base, LINUX_FILE, { name: "@fixture/foo", version: UNIT_VERSION });

    const error = await scanRefusal({ atlas: ATLAS_UNIT });

    expect(error.message).toBe(
      `Release unit atlas member @fixture/foo (${LINUX_FILE}) is also the workspace package @fixture/foo`,
    );
    expect(error.hint).toBe("Give every member of units.atlas.members its own manifest and package name");
  });

  test("refuses a member file that is a workspace package", async () => {
    createFixture();
    const workspaceFile = "packages/foo/package.json";

    const error = await scanRefusal({ shared: { ...ATLAS_UNIT, members: [workspaceFile], root: "packages" } });

    expect(error.message).toBe(
      `Release unit shared member @fixture/foo (${workspaceFile}) is also the workspace package @fixture/foo`,
    );
  });

  test("refuses a launcher whose name is a workspace package", async () => {
    const base = createFixture();
    writeAtlas(base, { name: "@fixture/uses-atlas" });

    const error = await scanRefusal({ atlas: ATLAS_UNIT });

    expect(error.message).toBe(
      `Release unit atlas member @fixture/uses-atlas (${LAUNCHER_FILE}) is also the workspace package @fixture/uses-atlas`,
    );
  });

  test("refuses a member that belongs to another unit", async () => {
    createFixture();

    const error = await scanRefusal({ atlas: ATLAS_UNIT, copy: { ...ATLAS_UNIT, members: [LINUX_FILE] } });

    expect(error.message).toBe(
      `Release unit copy member ${LINUX} (${LINUX_FILE}) is also the member ${LINUX} of release unit atlas`,
    );
  });
});

describe("release unit commits and changelog", () => {
  async function analyzeCommit(paths: readonly string[]): Promise<string[]> {
    const base = createFixture();
    initRepository(base, { commit: "chore: initialise fixture" });
    const config = new ConfigManager<SisyphusConfig>(join(base, ".sisyphus/config.json"), SISYPHUS_DEFAULT_CONFIG);
    config.set("lastStone", { commit: await git(base, "rev-parse", "HEAD"), date: "2026-12-23" });
    config.set("units", { atlas: ATLAS_UNIT });
    for (const path of paths) writeFileSync(join(base, path), "changed\n");
    await git(base, "add", "--", ...paths);
    await git(base, "commit", "-q", "-m", "fix: change the fixture");

    const groups = await new CommitAnalyzer(config).analyze();
    return groups.flatMap((group) => [...group.packages]).sort();
  }

  test("maps a commit that touches the unit's own sources to the unit", async () => {
    expect(await analyzeCommit(["atlas/src/main.blood"])).toEqual([LAUNCHER]);
  });

  test("maps a commit inside a member directory to the unit, never to the member", async () => {
    expect(await analyzeCommit(["atlas/npm/atlas-linux-x64/README.md"])).toEqual([LAUNCHER]);
  });

  test("leaves the unit out of a commit outside its root", async () => {
    expect(await analyzeCommit(["packages/foo/index.ts"])).toEqual(["@fixture/foo"]);
  });

  test("writes the unit's changelog entry at the root of the unit", async () => {
    createFixture();
    const pkg = (await unitPackage()).withBump(BumpType.Patch);
    const stone = Stone.fromJson({ id: "0001-atlas", message: "Fix atlas", patch: [LAUNCHER] });

    const changelogs = await new ChangelogGenerator(SISYPHUS_DEFAULT_CONFIG.changelog).render([stone], [pkg]);

    expect(changelogs.map((changelog) => changelog.file)).toEqual(["atlas/CHANGELOG.md"]);
    expect(changelogs[0]?.entry).toContain("0.9.1");
    expect(getChangelogFiles(SISYPHUS_DEFAULT_CONFIG.changelog, [pkg])).toEqual(["atlas/CHANGELOG.md"]);
  });
});

describe("release units in the dependents graph", () => {
  test("bump the unit once from a stone that names its launcher", async () => {
    createFixture();
    const { packages } = await scanUnits();
    const stone = Stone.fromJson({ id: "0001-atlas", message: "Ship atlas", minor: [LAUNCHER] });

    const updated = Package.applyStone(stone, packages);

    expect(updated.map((pkg) => [pkg.name, pkg.newVersion, pkg.unit?.id])).toEqual([[LAUNCHER, "0.10.0", "atlas"]]);
  });

  test("make a workspace package that depends on the launcher a dependent, and never a member", async () => {
    createFixture();
    const { packages } = await scanUnits();

    const dependents = collectDependents([{ bump: BumpType.Patch, name: LAUNCHER }], packages, {
      kinds: SISYPHUS_DEFAULT_CONFIG.dependents.kinds,
    });

    expect(dependents).toEqual(["@fixture/uses-atlas"]);
  });

  test("order the unit as one node before its dependents", async () => {
    createFixture();
    const { packages } = await scanUnits();
    const selected = ["@fixture/uses-atlas", LAUNCHER, "@fixture/foo"].map((name) => packages.get(name));

    const { cycle, ordered } = orderForRelease(selected.filter((pkg): pkg is Package => pkg !== undefined));

    expect(cycle).toEqual([]);
    expect(ordered.map((pkg) => pkg.name)).toEqual(["@fixture/atlas", "@fixture/foo", "@fixture/uses-atlas"]);
  });
});
