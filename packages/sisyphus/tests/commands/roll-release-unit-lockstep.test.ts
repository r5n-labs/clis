import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import { git } from "@r5n/cli-core/testing";
import { createRollCommand } from "../../src/commands/roll";
import type { GitProvider } from "../../src/providers";
import { getReleaseMetadataPaths, hashReleasePlan, hashReleaseSource } from "../../src/services/ReleaseSource";
import { StoneManager } from "../../src/services/StoneManager";
import type { ReleaseUnitConfig, SisyphusConfig } from "../../src/types";
import { runCommand } from "../helpers/context";
import { commitPaths, type Fixture, makeConfig, releaseFixtureFactory } from "../helpers/release-orchestrator";
import { type RollArgs, runRoll, runRollJson } from "../helpers/roll";

const OLD = "0.9.0";
const NEW = "0.9.1";
const LAUNCHER = "@fixture/atlas";
const DARWIN = "@fixture/atlas-darwin-arm64";
const LINUX = "@fixture/atlas-linux-x64";
const DARWIN_FILE = "atlas/npm/atlas-darwin-arm64/package.json";
const LINUX_FILE = "atlas/npm/atlas-linux-x64/package.json";
const LAUNCHER_FILE = "atlas/npm/atlas/package.json";
const BLOOD_FILE = "atlas/package.blood";
const CHANGELOG_FILE = "atlas/CHANGELOG.md";
const UNIT_STONE_FILE = ".sisyphus/stones/0002-atlasatl.json";
const RELEASE_BRANCH = "sisyphus/release";
const UNIT_FILES = [DARWIN_FILE, LINUX_FILE, LAUNCHER_FILE, BLOOD_FILE];
const LOCAL_RELEASE: Partial<RollArgs> = { createRelease: false, npm: false, push: false, tags: false };

const ATLAS_UNIT: ReleaseUnitConfig = {
  members: [DARWIN_FILE, LINUX_FILE, LAUNCHER_FILE],
  prebuilt: { command: ["sh", "atlas/scripts/pack.sh"], tarballs: "atlas/.build/npm/tarballs" },
  root: "atlas",
  versionFiles: [{ path: BLOOD_FILE, pattern: '^\\s*version:\\s*"([^"]+)"' }],
};

function writeFile(root: string, file: string, content: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
}

function writeJson(root: string, file: string, value: unknown): void {
  writeFile(root, file, `${JSON.stringify(value, null, 2)}\n`);
}

function writeUnitVersions(root: string, members: string, blood = members): void {
  writeJson(root, DARWIN_FILE, { name: DARWIN, version: members });
  writeJson(root, LINUX_FILE, { name: LINUX, version: members });
  writeJson(root, LAUNCHER_FILE, {
    name: LAUNCHER,
    optionalDependencies: { [DARWIN]: members, [LINUX]: members },
    version: members,
  });
  writeFile(root, BLOOD_FILE, `Package {\n    version: "${blood}"\n    toolchain: "0.0.19"\n}\n`);
}

function errorTag(error: unknown): string | undefined {
  return error instanceof Exit ? error._tag : undefined;
}

describe("release unit lockstep in a roll", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;
  let config: ConfigManager<SisyphusConfig>;

  async function setupUnit(blood = OLD): Promise<void> {
    fixture = await setupFixture(false);
    writeUnitVersions(fixture.root, OLD, blood);
    writeJson(fixture.root, UNIT_STONE_FILE, { id: "0002-atlasatl", message: "Fix atlas", patch: [LAUNCHER] });
    config = makeConfig(fixture.root);
    config.set("units", { atlas: ATLAS_UNIT });
    await commitPaths(fixture.root, "add the atlas unit", "-A");
  }

  test("commits every member manifest and version file at the new version beside the unit changelog", async () => {
    await setupUnit();

    await runRoll(config, { ...LOCAL_RELEASE, changelog: true });

    const committed = (await git(fixture.root, "show", "--name-only", "--format=", "HEAD")).split("\n");
    expect(committed).toEqual(expect.arrayContaining([...UNIT_FILES, CHANGELOG_FILE]));
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
    expect(JSON.parse(await git(fixture.root, "show", `HEAD:${LAUNCHER_FILE}`))).toEqual({
      name: LAUNCHER,
      optionalDependencies: { [DARWIN]: NEW, [LINUX]: NEW },
      version: NEW,
    });
    expect(JSON.parse(await git(fixture.root, "show", `HEAD:${LINUX_FILE}`)).version).toBe(NEW);
    expect(await git(fixture.root, "show", `HEAD:${BLOOD_FILE}`)).toBe(
      `Package {\n    version: "${NEW}"\n    toolchain: "0.0.19"\n}`,
    );
    expect(await git(fixture.root, "show", `HEAD:${CHANGELOG_FILE}`)).toContain(NEW);
  });

  test("refuses a roll while a version file has uncommitted changes", async () => {
    await setupUnit();
    writeFile(fixture.root, BLOOD_FILE, `Package {\n    version: "${OLD}"\n    toolchain: "0.0.20"\n}\n`);
    const head = await git(fixture.root, "rev-parse", "HEAD");

    await expect(runRoll(config, LOCAL_RELEASE)).rejects.toThrow("Release files have uncommitted changes");

    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(head);
  });

  test("refuses a roll of a unit that is not in lockstep before it changes any file", async () => {
    await setupUnit("0.8.0");
    const head = await git(fixture.root, "rev-parse", "HEAD");

    const outcome = await runRollJson(config, LOCAL_RELEASE);

    expect(errorTag(outcome.error)).toBe("ReleaseUnitVersionMismatch");
    expect((outcome.error as Error).message).toBe(
      `Release unit atlas is not in lockstep at ${OLD}: ${BLOOD_FILE} version is 0.8.0`,
    );
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(head);
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
  });

  test("reports a unit that is not in lockstep as a blocker of the dry run", async () => {
    await setupUnit("0.8.0");

    const outcome = await runRollJson(config, { ...LOCAL_RELEASE, dryRun: true });

    expect(outcome.exitCode).toBe(1);
    expect(outcome.reports[0]).toMatchObject({
      blockers: [
        {
          hint: `Set every member, pin between members and version file of atlas to ${OLD}, then release again`,
          message: `Release unit atlas is not in lockstep at ${OLD}: ${BLOOD_FILE} version is 0.8.0`,
        },
      ],
      status: "blocked",
    });
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
  });

  test("writes, stages and commits the unit's files on the release branch and records the unit under its launcher", async () => {
    await setupUnit();
    await Bun.$`git push -q origin HEAD:main`.quiet();
    await Bun.$`git checkout -qb feature`.quiet();

    await runCommand(
      createRollCommand(async () => releasePrProvider()),
      { args: { abort: false, pr: true, publishOnly: false, resume: false, yes: false }, config, positionals: {} },
    );

    for (const file of [DARWIN_FILE, LINUX_FILE, LAUNCHER_FILE]) {
      expect(JSON.parse(await git(fixture.root, "show", `${RELEASE_BRANCH}:${file}`)).version).toBe(NEW);
    }
    expect(await git(fixture.root, "show", `${RELEASE_BRANCH}:${BLOOD_FILE}`)).toContain(`version: "${NEW}"`);
    expect(await git(fixture.root, "show", `${RELEASE_BRANCH}:${CHANGELOG_FILE}`)).toContain(NEW);
    const prepared = JSON.parse(await git(fixture.root, "show", `${RELEASE_BRANCH}:.sisyphus/config.json`));
    expect(prepared.currentRelease.packages[LAUNCHER]).toEqual({ newVersion: NEW, oldVersion: OLD });
    expect(Object.keys(prepared.currentRelease.packages)).not.toContain(LINUX);

    await Bun.$`git checkout -q ${RELEASE_BRANCH}`.quiet();
    const outcome = await runRollJson(makeConfig(fixture.root), {
      dryRun: true,
      npm: false,
      publishOnly: true,
      tags: true,
    });
    expect(outcome.error).toBeNull();
    expect(outcome.reports[0]).toMatchObject({ status: "planned" });
  });

  async function prepareRelease(stale: (root: string) => void): Promise<void> {
    await setupUnit();
    const manager = new StoneManager(config);
    const stones = await manager.list();
    const timestamp = await manager.archive(stones);
    writeUnitVersions(fixture.root, NEW);
    stale(fixture.root);
    writeJson(fixture.root, "packages/foo/package.json", { name: "@fixture/foo", private: true, version: "1.0.1" });
    const plan = {
      packages: {
        "@fixture/foo": { newVersion: "1.0.1", oldVersion: "1.0.0" },
        [LAUNCHER]: { newVersion: NEW, oldVersion: OLD },
      },
      sourceHash: await hashReleaseSource(...getReleaseMetadataPaths(config)),
      stoneIds: stones.map((stone) => stone.id),
      timestamp,
    };
    config.set("currentRelease", {
      ...plan,
      planHash: hashReleasePlan(
        plan,
        stones.map((stone) => stone.toJson()),
      ),
    });
    await commitPaths(fixture.root, "prepare a release with stale unit files", "-A");
  }

  test.each([
    {
      name: "a version file",
      problems: `${BLOOD_FILE} version is ${OLD}`,
      stale: (root: string) => writeUnitVersions(root, NEW, OLD),
    },
    {
      name: "a platform member",
      problems: `${LINUX_FILE} version is ${OLD}`,
      stale: (root: string) => writeJson(root, LINUX_FILE, { name: LINUX, version: OLD }),
    },
    {
      name: "a pin between members",
      problems: `${LAUNCHER_FILE} optionalDependencies.${LINUX} is ${OLD}`,
      stale: (root: string) =>
        writeJson(root, LAUNCHER_FILE, {
          name: LAUNCHER,
          optionalDependencies: { [DARWIN]: NEW, [LINUX]: OLD },
          version: NEW,
        }),
    },
    {
      name: "every file, the launcher included",
      problems: [
        `${DARWIN_FILE} version is ${OLD}`,
        `${LINUX_FILE} version is ${OLD}`,
        `${LAUNCHER_FILE} version is ${OLD}`,
        `${LAUNCHER_FILE} optionalDependencies.${DARWIN} is ${OLD}`,
        `${LAUNCHER_FILE} optionalDependencies.${LINUX} is ${OLD}`,
        `${BLOOD_FILE} version is ${OLD}`,
      ].join("; "),
      stale: (root: string) => writeUnitVersions(root, OLD),
    },
  ])("refuses to publish a prepared unit when $name is not at the release version", async ({ problems, stale }) => {
    await prepareRelease(stale);

    for (const dryRun of [true, false]) {
      const outcome = await runRollJson(config, { dryRun, npm: false, publishOnly: true, tags: true });

      expect(errorTag(outcome.error)).toBe("ReleaseVersionMismatch");
      expect((outcome.error as Exit).message).toBe(`Release unit atlas is not at ${NEW}: ${problems}`);
      expect((outcome.error as Exit).hint).toBe("Check out the exact release commit before publishing");
    }
    expect(await git(fixture.root, "tag", "--list")).toBe("");
  });
});

function releasePrProvider(): GitProvider {
  const pullRequest = {
    author: "sisyphus",
    baseBranch: "main",
    body: "",
    headBranch: RELEASE_BRANCH,
    labels: [],
    mergeCommitSha: null,
    merged: false,
    number: 7,
    title: "release",
    url: "https://example.invalid/pull/7",
  };
  const provider: Pick<GitProvider, "createPr" | "ensureLabelExists" | "findPr" | "getDefaultBranch" | "updatePr"> = {
    createPr: async () => pullRequest,
    ensureLabelExists: async () => undefined,
    findPr: async () => null,
    getDefaultBranch: async () => "main",
    updatePr: async () => undefined,
  };
  return provider as GitProvider;
}
