import { beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ConfigManager } from "@r5n/cli-core";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import { Package } from "../../src/domain/Package";
import type { ReleaseUnit } from "../../src/domain/ReleaseUnit";
import { Stone } from "../../src/domain/Stone";
import { initializeExternalRelease } from "../../src/services/release/ledger-plan";
import { createReleaseSession, NON_INTERACTIVE_RUNTIME } from "../../src/services/release/session";
import { ReleaseLedger, type ReleaseLedgerPackageInput } from "../../src/services/release-ledger";
import type { SisyphusConfig } from "../../src/types";
import { createTestLedger, type Fixture, releaseFixtureFactory } from "../helpers/release-orchestrator";

const OLD = "0.9.0";
const NEW = "0.9.1";
const LAUNCHER = "@fixture/atlas";
const DARWIN = "@fixture/atlas-darwin-arm64";
const LINUX = "@fixture/atlas-linux-x64";
const DARWIN_FILE = "atlas/npm/atlas-darwin-arm64/package.json";
const LINUX_FILE = "atlas/npm/atlas-linux-x64/package.json";
const LAUNCHER_FILE = "atlas/npm/atlas/package.json";
const FOO = "@fixture/foo";
const FOO_FILE = "packages/foo/package.json";
const BAR = "@fixture/bar";
const BAR_FILE = "packages/bar/package.json";

const UNIT: ReleaseUnit = {
  id: "atlas",
  members: [
    { file: DARWIN_FILE, isPrivate: false, name: DARWIN },
    { file: LINUX_FILE, isPrivate: true, name: LINUX },
    { file: LAUNCHER_FILE, isPrivate: false, name: LAUNCHER },
  ],
  prebuilt: { command: ["true"], tarballs: "atlas/.build/npm/tarballs" },
  root: "atlas",
  versionFiles: [],
};

const STONE = Stone.fromJson({ id: "0001-testtest", message: "ship it", patch: [FOO, LAUNCHER] });

function member(name: string, file: string, releasedBy?: string): ReleaseLedgerPackageInput {
  return { file, isPrivate: false, name, newVersion: NEW, version: OLD, ...(releasedBy ? { releasedBy } : {}) };
}

const UNIT_PACKAGES: ReleaseLedgerPackageInput[] = [
  member(DARWIN, DARWIN_FILE, LAUNCHER),
  member(LINUX, LINUX_FILE, LAUNCHER),
  member(LAUNCHER, LAUNCHER_FILE),
];

const PROVIDER_RELEASE = { notes: "notes", tag: `${LAUNCHER}@${NEW}`, title: `${LAUNCHER} v${NEW}` };

describe("release ledger with release unit members", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setupFixture(false);
    const manifests: Array<[string, string, string, boolean]> = [
      [DARWIN_FILE, DARWIN, OLD, false],
      [LINUX_FILE, LINUX, OLD, true],
      [LAUNCHER_FILE, LAUNCHER, OLD, false],
      [FOO_FILE, FOO, "1.0.0", false],
      [BAR_FILE, BAR, "2.0.0", false],
    ];
    for (const [file, name, version, isPrivate] of manifests) {
      mkdirSync(dirname(join(fixture.root, file)), { recursive: true });
      writeFileSync(join(fixture.root, file), `${JSON.stringify({ name, private: isPrivate, version })}\n`);
    }
  });

  test("records a unit as its members in configured order, launcher last, with a tag and an npm operation each", async () => {
    const config = new ConfigManager<SisyphusConfig>(`${fixture.root}/.sisyphus/config.json`, SISYPHUS_DEFAULT_CONFIG);
    const session = createReleaseSession(
      config,
      { changelog: false, createRelease: false, dryRun: false, npm: true, push: false, tags: true },
      NON_INTERACTIVE_RUNTIME,
    );
    const packages = [
      new Package({ file: FOO_FILE, name: FOO, newVersion: "1.0.1", version: "1.0.0" }),
      new Package({ file: LAUNCHER_FILE, name: LAUNCHER, newVersion: NEW, unit: UNIT, version: OLD }),
      new Package({ file: BAR_FILE, name: BAR, newVersion: "2.0.1", version: "2.0.0" }),
    ];

    await initializeExternalRelease(session, packages, [STONE], false);

    const data = session.ledger?.data;
    expect(data?.packages).toEqual([
      { file: FOO_FILE, isPrivate: false, name: FOO, newVersion: "1.0.1", oldVersion: "1.0.0" },
      { file: DARWIN_FILE, isPrivate: false, name: DARWIN, newVersion: NEW, oldVersion: OLD, releasedBy: LAUNCHER },
      { file: LINUX_FILE, isPrivate: true, name: LINUX, newVersion: NEW, oldVersion: OLD, releasedBy: LAUNCHER },
      { file: LAUNCHER_FILE, isPrivate: false, name: LAUNCHER, newVersion: NEW, oldVersion: OLD },
      { file: BAR_FILE, isPrivate: false, name: BAR, newVersion: "2.0.1", oldVersion: "2.0.0" },
    ]);
    expect(data?.releaseTags).toEqual(
      [`${FOO}@1.0.1`, `${DARWIN}@${NEW}`, `${LINUX}@${NEW}`, `${LAUNCHER}@${NEW}`, `${BAR}@2.0.1`].sort(),
    );
    expect(Object.keys(data?.operations.npm ?? {})).toEqual([FOO, DARWIN, LAUNCHER, BAR]);
    expect(data?.schemaVersion).toBe(1);
  });

  test("keeps the ledger of a release without units free of releasedBy", async () => {
    const ledger = await createTestLedger(fixture.root, { publishOnly: false, tags: true }, [member(FOO, FOO_FILE)]);

    expect(ledger.data.packages).toEqual([
      { file: FOO_FILE, isPrivate: false, name: FOO, newVersion: NEW, oldVersion: OLD },
    ]);
    expect(Object.hasOwn(JSON.parse(readFileSync(ledger.activePath, "utf8")).packages[0], "releasedBy")).toBe(false);
  });

  test.each([
    {
      message: "Invalid release ledger at packages[0].releasedBy: must name another package",
      packages: [member(DARWIN, DARWIN_FILE, DARWIN), member(LAUNCHER, LAUNCHER_FILE)],
    },
    {
      message: `Invalid release ledger at packages[0].releasedBy: names unknown package ${FOO}`,
      packages: [member(DARWIN, DARWIN_FILE, FOO), member(LAUNCHER, LAUNCHER_FILE)],
    },
    {
      message: `Invalid release ledger at packages[0].releasedBy: names ${LINUX}, which is released by ${LAUNCHER}`,
      packages: [
        member(DARWIN, DARWIN_FILE, LINUX),
        member(LINUX, LINUX_FILE, LAUNCHER),
        member(LAUNCHER, LAUNCHER_FILE),
      ],
    },
    {
      message: `Invalid release ledger at packages[0].releasedBy: names ${LAUNCHER}, which is at other versions`,
      packages: [member(DARWIN, DARWIN_FILE, LAUNCHER), { ...member(LAUNCHER, LAUNCHER_FILE), newVersion: "0.10.0" }],
    },
  ])("refuses a malformed releasedBy: $message", async ({ message, packages }) => {
    await expect(createTestLedger(fixture.root, { publishOnly: false }, packages)).rejects.toThrow(message);
  });

  test("refuses a provider release for a member that the launcher's release covers", async () => {
    const ledger = await createTestLedger(fixture.root, { createRelease: true, publishOnly: false }, UNIT_PACKAGES);

    await expect(ledger.configureProviderRelease(LINUX, PROVIDER_RELEASE)).rejects.toThrow(
      `Invalid release ledger at operations.providerReleases.${LINUX}: ${LINUX} is released by ${LAUNCHER}`,
    );

    await ledger.configureProviderRelease(LAUNCHER, PROVIDER_RELEASE);
    const stored = JSON.parse(readFileSync(ledger.activePath, "utf8"));
    stored.operations.providerReleases[LINUX] = { ...PROVIDER_RELEASE, state: "pending" };
    writeFileSync(ledger.activePath, JSON.stringify(stored));

    await expect(ReleaseLedger.loadActive(fixture.root)).rejects.toThrow(
      `Invalid release ledger at operations.providerReleases.${LINUX}: ${LINUX} is released by ${LAUNCHER}`,
    );
  });

  test("completes with a provider release for the launcher only", async () => {
    const ledger = await createTestLedger(fixture.root, { createRelease: true, publishOnly: false }, [
      ...UNIT_PACKAGES,
      member(FOO, FOO_FILE),
    ]);
    await ledger.configureProviderRelease(LAUNCHER, PROVIDER_RELEASE);
    await ledger.configureProviderRelease(FOO, { ...PROVIDER_RELEASE, tag: `${FOO}@${NEW}`, title: FOO });
    await ledger.setPhase("local-ready");
    await ledger.setPhase("external");
    for (const name of [LAUNCHER, FOO]) {
      await ledger.markProviderRelease(name, "started");
      if (name === FOO) {
        await expect(ledger.complete()).rejects.toThrow(`provider release for ${FOO} is started`);
      }
      await ledger.markProviderRelease(name, "completed");
    }

    const history = await ledger.complete();

    expect(JSON.parse(readFileSync(history, "utf8")).phase).toBe("completed");
  });

  test("still requires a provider release for every package without releasedBy", async () => {
    const ledger = await createTestLedger(fixture.root, { createRelease: true, publishOnly: false }, UNIT_PACKAGES);
    await ledger.setPhase("local-ready");

    await expect(ledger.complete()).rejects.toThrow(`provider release for ${LAUNCHER} is not configured`);
  });
});
