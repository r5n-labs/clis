import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { Package } from "../../src/domain/Package";
import type { ReleaseUnit } from "../../src/domain/ReleaseUnit";
import { PackageUpdater } from "../../src/services/PackageUpdater";
import { findUnitVersionProblems } from "../../src/services/release-unit-version";

const OLD = "0.9.0";
const NEW = "0.10.0";
const LAUNCHER = "@fixture/atlas";
const DARWIN = "@fixture/atlas-darwin-arm64";
const LINUX = "@fixture/atlas-linux-x64";
const DARWIN_FILE = "atlas/npm/atlas-darwin-arm64/package.json";
const LINUX_FILE = "atlas/npm/atlas-linux-x64/package.json";
const LAUNCHER_FILE = "atlas/npm/atlas/package.json";
const BLOOD_FILE = "atlas/package.blood";
const VERSION_PATTERN = '^\\s*version:\\s*"([^"]+)"';

const UNIT: ReleaseUnit = {
  id: "atlas",
  members: [
    { file: DARWIN_FILE, isPrivate: false, name: DARWIN },
    { file: LINUX_FILE, isPrivate: false, name: LINUX },
    { file: LAUNCHER_FILE, isPrivate: false, name: LAUNCHER },
  ],
  prebuilt: { command: ["sh", "atlas/scripts/pack.sh"], tarballs: "atlas/.build/npm/tarballs" },
  root: "atlas",
  versionFiles: [{ path: BLOOD_FILE, pattern: VERSION_PATTERN }],
};

const FILES = [DARWIN_FILE, LINUX_FILE, LAUNCHER_FILE, BLOOD_FILE] as const;

const originalCwd = process.cwd();
let root: string;

function write(file: string, content: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
}

function read(file: string): string {
  return readFileSync(join(root, file), "utf-8");
}

function snapshot(): Record<string, string> {
  return Object.fromEntries(FILES.map((file) => [file, read(file)]));
}

function bloodFile(version: string, extra = ""): string {
  return `Package {\n    name: "atlas"\n    version: "${version}"\n    toolchain: "0.0.19"\n${extra}}\n`;
}

function writeUnit(version = OLD): void {
  write(DARWIN_FILE, `${JSON.stringify({ cpu: ["arm64"], name: DARWIN, version }, null, 2)}\n`);
  write(LINUX_FILE, `{\n    "name": "${LINUX}",\n    "version": "${version}",\n    "os": ["linux"]\n}\n`);
  write(
    LAUNCHER_FILE,
    `${JSON.stringify(
      {
        bin: { atlas: "bin/atlas" },
        dependencies: { "left-pad": "1.3.0" },
        devDependencies: { [DARWIN]: version },
        name: LAUNCHER,
        optionalDependencies: { [DARWIN]: version, [LINUX]: version },
        version,
      },
      null,
      2,
    )}\n`,
  );
  write(BLOOD_FILE, bloodFile(version));
}

function unitPackage(version = OLD, newVersion = NEW): Package {
  return new Package({ file: LAUNCHER_FILE, name: LAUNCHER, newVersion, unit: UNIT, version });
}

async function refusal(run: () => Promise<unknown>): Promise<Exit> {
  const error = await run().then(
    () => undefined,
    (failure: unknown) => failure,
  );
  if (error instanceof Exit) return error;
  throw new Error(`Expected an Exit, got ${String(error)}`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sisyphus-unit-version-"));
  process.chdir(root);
  writeUnit();
});

afterEach(() => {
  process.chdir(originalCwd);
  rmSync(root, { force: true, recursive: true });
});

describe("lockstep version writer", () => {
  test("moves every member version, every pin between members and every version file to the new version", async () => {
    await new PackageUpdater().updateAll([unitPackage()]);

    expect(read(DARWIN_FILE)).toBe(`${JSON.stringify({ cpu: ["arm64"], name: DARWIN, version: NEW }, null, 2)}\n`);
    expect(read(LINUX_FILE)).toBe(`{\n    "name": "${LINUX}",\n    "version": "${NEW}",\n    "os": ["linux"]\n}\n`);
    expect(JSON.parse(read(LAUNCHER_FILE))).toEqual({
      bin: { atlas: "bin/atlas" },
      dependencies: { "left-pad": "1.3.0" },
      devDependencies: { [DARWIN]: NEW },
      name: LAUNCHER,
      optionalDependencies: { [DARWIN]: NEW, [LINUX]: NEW },
      version: NEW,
    });
    expect(read(BLOOD_FILE)).toBe(bloodFile(NEW));
    expect(await findUnitVersionProblems(UNIT, NEW)).toEqual([]);
  });

  test("gives every written file back byte for byte on rollback", async () => {
    const before = snapshot();
    const updater = new PackageUpdater();

    await updater.updateAll([unitPackage()]);
    await updater.rollback();

    expect(snapshot()).toEqual(before);
  });

  test("refuses a unit that is not in lockstep, names every disagreeing location and writes nothing", async () => {
    write(LINUX_FILE, `${JSON.stringify({ name: LINUX, version: "0.8.0" }, null, 2)}\n`);
    write(
      LAUNCHER_FILE,
      `${JSON.stringify({ name: LAUNCHER, optionalDependencies: { [DARWIN]: "^0.9.0", [LINUX]: OLD }, version: OLD }, null, 2)}\n`,
    );
    write(BLOOD_FILE, bloodFile("0.8.0"));
    const before = snapshot();

    const error = await refusal(() => new PackageUpdater().updateAll([unitPackage()]));

    expect(error._tag).toBe("ReleaseUnitVersionMismatch");
    expect(error.message).toBe(
      `Release unit atlas is not in lockstep at ${OLD}: ${LINUX_FILE} version is 0.8.0; ${LAUNCHER_FILE} optionalDependencies.${DARWIN} is ^0.9.0; ${BLOOD_FILE} version is 0.8.0`,
    );
    expect(error.hint).toBe(
      `Set every member, pin between members and version file of atlas to ${OLD}, then release again`,
    );
    expect(snapshot()).toEqual(before);
  });

  test("moves every location of a file that holds several of them", async () => {
    const unit: ReleaseUnit = {
      ...UNIT,
      versionFiles: [
        { path: BLOOD_FILE, pattern: VERSION_PATTERN },
        { path: BLOOD_FILE, pattern: '^\\s*release:\\s*"([^"]+)"' },
        { path: LINUX_FILE, pattern: '"build":\\s*"([^"]+)"' },
      ],
    };
    write(BLOOD_FILE, bloodFile(OLD, `    release: "${OLD}"\n`));
    write(LINUX_FILE, `{\n    "name": "${LINUX}",\n    "version": "${OLD}",\n    "build": "${OLD}"\n}\n`);
    const pkg = new Package({ file: LAUNCHER_FILE, name: LAUNCHER, newVersion: NEW, unit, version: OLD });
    const before = snapshot();
    const updater = new PackageUpdater();

    await updater.updateAll([pkg]);

    expect(read(BLOOD_FILE)).toBe(bloodFile(NEW, `    release: "${NEW}"\n`));
    expect(read(LINUX_FILE)).toBe(`{\n    "name": "${LINUX}",\n    "version": "${NEW}",\n    "build": "${NEW}"\n}\n`);
    expect(await findUnitVersionProblems(unit, NEW)).toEqual([]);

    await updater.rollback();
    expect(snapshot()).toEqual(before);
  });

  test("names a member without a version as missing", async () => {
    write(DARWIN_FILE, `${JSON.stringify({ name: DARWIN }, null, 2)}\n`);

    expect(await findUnitVersionProblems(UNIT, OLD)).toEqual([`${DARWIN_FILE} version is missing`]);
  });

  test.each([
    ["no line", 'Package {\n    name: "atlas"\n}\n', 0],
    ["two lines", bloodFile(OLD, `    version: "${OLD}"\n`), 2],
  ])("refuses a version file whose pattern matches %s", async (_name, content, count) => {
    write(BLOOD_FILE, content);

    const error = await refusal(() => new PackageUpdater().updateAll([unitPackage()]));

    expect(error._tag).toBe("ReleaseUnitVersionMismatch");
    expect(error.message).toBe(
      `Release unit atlas is not in lockstep at ${OLD}: ${BLOOD_FILE} matches its version pattern ${count} times`,
    );
    expect(read(LAUNCHER_FILE)).toContain(`"version": "${OLD}"`);
  });

  test("refuses a member manifest that cannot be read, naming the unit and the file", async () => {
    rmSync(join(root, LINUX_FILE));

    const error = await refusal(() => new PackageUpdater().updateAll([unitPackage()]));

    expect(error.message).toStartWith(`Release unit atlas cannot read ${LINUX_FILE}: `);
    expect(read(DARWIN_FILE)).toContain(`"version": "${OLD}"`);
  });

  test("lists the members' manifests and version files as the files a unit release owns", () => {
    expect(unitPackage().releaseFiles).toEqual([...FILES]);
    expect(new Package({ file: "packages/foo/package.json", name: "@fixture/foo", version: OLD }).releaseFiles).toEqual(
      ["packages/foo/package.json"],
    );
  });
});
