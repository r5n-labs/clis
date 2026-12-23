import { describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { type ConfigManager, Exit } from "@r5n/cli-core";
import { git } from "@r5n/cli-core/testing";
import { ReleaseLedger } from "../../src/services/release-ledger";
import type { ReleaseUnitConfig, SisyphusConfig } from "../../src/types";
import { runSis } from "../helpers/cli";
import { GITHUB_OWNER, GITHUB_REPO, routeGitHubRemote } from "../helpers/github-remote";
import { commitPaths, type Fixture, makeConfig, releaseFixtureFactory } from "../helpers/release-orchestrator";
import { runRollJson } from "../helpers/roll";

const EXECUTABLE_MODE = 0o755;
const OLD = "0.9.0";
const NEW = "0.9.1";
const FOO = "@fixture/foo";
const LAUNCHER = "@fixture/atlas";
const DARWIN = "@fixture/atlas-darwin-arm64";
const LINUX = "@fixture/atlas-linux-x64";
const DARWIN_FILE = "atlas/npm/atlas-darwin-arm64/package.json";
const LINUX_FILE = "atlas/npm/atlas-linux-x64/package.json";
const LAUNCHER_FILE = "atlas/npm/atlas/package.json";
const UNIT_STONE_FILE = ".sisyphus/stones/0002-atlasatl.json";
const MEMBER_TAGS = [`${DARWIN}@${NEW}`, `${LINUX}@${NEW}`, `${LAUNCHER}@${NEW}`];
const ALL_TAGS = [`${FOO}@1.0.1`, ...MEMBER_TAGS].sort();
const PUSH_ARGS = { changelog: false, createRelease: false, npm: false, push: true, tags: true };

const ATLAS_UNIT: ReleaseUnitConfig = {
  members: [DARWIN_FILE, LINUX_FILE, LAUNCHER_FILE],
  prebuilt: { command: ["sh", "atlas/scripts/pack.sh"], tarballs: "atlas/.build/npm/tarballs" },
  root: "atlas",
  versionFiles: [],
};

function writeJson(root: string, file: string, value: unknown): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), `${JSON.stringify(value, null, 2)}\n`);
}

function rejectRemoteTags(remote: string): string {
  const hookPath = join(remote, "hooks/update");
  writeFileSync(hookPath, '#!/bin/sh\ncase "$1" in\n  refs/tags/*) exit 1 ;;\nesac\nexit 0\n');
  chmodSync(hookPath, EXECUTABLE_MODE);
  return hookPath;
}

async function remoteTags(remote: string): Promise<string[]> {
  const listed = await git(remote, "for-each-ref", "--format=%(refname:strip=2)", "refs/tags");
  return listed.split("\n").filter(Boolean).sort();
}

async function tagTargets(root: string, tags: readonly string[]): Promise<string[]> {
  return Promise.all(tags.map((tag) => git(root, "rev-parse", `refs/tags/${tag}^{commit}`)));
}

describe("release unit members in a roll", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;
  let config: ConfigManager<SisyphusConfig>;

  async function setupUnit(): Promise<void> {
    fixture = await setupFixture(false);
    writeJson(fixture.root, DARWIN_FILE, { name: DARWIN, version: OLD });
    writeJson(fixture.root, LINUX_FILE, { name: LINUX, version: OLD });
    writeJson(fixture.root, LAUNCHER_FILE, {
      name: LAUNCHER,
      optionalDependencies: { [DARWIN]: OLD, [LINUX]: OLD },
      version: OLD,
    });
    writeJson(fixture.root, UNIT_STONE_FILE, { id: "0002-atlasatl", message: "Fix atlas", patch: [LAUNCHER] });
    config = makeConfig(fixture.root);
    config.set("units", { atlas: ATLAS_UNIT });
    await commitPaths(fixture.root, "add the atlas unit", "-A");
  }

  test("tags every member at the release commit and pushes every tag", async () => {
    await setupUnit();

    const { error, reports } = await runRollJson(config, PUSH_ARGS);

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ status: "completed", tags: ALL_TAGS });
    const head = await git(fixture.root, "rev-parse", "HEAD");
    expect(await tagTargets(fixture.root, ALL_TAGS)).toEqual(ALL_TAGS.map(() => head));
    expect(await remoteTags(fixture.remote)).toEqual(ALL_TAGS);
  });

  test("refuses an existing member tag before it changes any file", async () => {
    await setupUnit();
    await Bun.$`git tag ${`${LINUX}@${NEW}`}`.quiet();
    const head = await git(fixture.root, "rev-parse", "HEAD");

    const { error } = await runRollJson(config, PUSH_ARGS);

    expect(error).toBeInstanceOf(Exit);
    expect((error as Exit)._tag).toBe("ReleaseTagExists");
    expect((error as Exit).message).toBe(`Release tags already exist: ${LINUX}@${NEW}`);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(head);
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
  });

  test("lists every member and every member tag in the dry-run report", async () => {
    await setupUnit();

    const { error, reports } = await runRollJson(config, { ...PUSH_ARGS, dryRun: true });

    expect(error).toBeNull();
    const report = reports[0] as { packages: Array<Record<string, unknown>>; status: string; tags: string[] };
    expect(report.status).toBe("planned");
    expect(report.tags).toEqual(ALL_TAGS);
    expect(report.packages.map(({ name, newVersion, oldVersion }) => ({ name, newVersion, oldVersion }))).toEqual(
      expect.arrayContaining([
        { name: DARWIN, newVersion: NEW, oldVersion: OLD },
        { name: LINUX, newVersion: NEW, oldVersion: OLD },
        { name: LAUNCHER, newVersion: NEW, oldVersion: OLD },
      ]),
    );
    const names = report.packages.map(({ name }) => name);
    expect(names.indexOf(LAUNCHER) - names.indexOf(DARWIN)).toBe(2);
    expect(names.indexOf(LINUX) - names.indexOf(DARWIN)).toBe(1);
  });

  test("creates one provider release, for the launcher, and completes", async () => {
    await setupUnit();
    const github = await routeGitHubRemote(fixture.root, fixture.remote);

    const { exitCode, stdout } = await runSis(
      ["roll", "--yes", "--json", "--tags", "--push", "--create-release", "--no-npm", "--no-changelog"],
      { cwd: fixture.root, env: github.env },
    );

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ operations: { providerReleases: true }, status: "completed" });
    const releases = github.ghCalls().filter(([command, action]) => command === "release" && action === "create");
    expect(releases.map((call) => call[2]).sort()).toEqual([`${LAUNCHER}@${NEW}`, `${FOO}@1.0.1`]);
    expect(releases.every((call) => call.includes(`${GITHUB_OWNER}/${GITHUB_REPO}`))).toBe(true);
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });

  test("resumes a rejected push by pushing every member tag", async () => {
    await setupUnit();
    const hook = rejectRemoteTags(fixture.remote);
    const failed = await runRollJson(config, PUSH_ARGS);
    expect(failed.error).toMatchObject({ _tag: "ReleasePushNotApplied" });
    expect((await ReleaseLedger.loadActive(fixture.root))?.data.packages.map((pkg) => pkg.releasedBy)).toEqual(
      expect.arrayContaining([LAUNCHER, LAUNCHER, undefined]),
    );
    rmSync(hook);

    const { error, reports } = await runRollJson(makeConfig(fixture.root), { resume: true });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ mode: "resume", status: "completed", tags: ALL_TAGS });
    expect(await remoteTags(fixture.remote)).toEqual(ALL_TAGS);
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });

  test("refuses to resume when the configured unit no longer matches the recorded members", async () => {
    await setupUnit();
    const hook = rejectRemoteTags(fixture.remote);
    await runRollJson(config, PUSH_ARGS);
    rmSync(hook);
    const releaseId = (await ReleaseLedger.loadActive(fixture.root))?.id;
    makeConfig(fixture.root).set("units", { atlas: { ...ATLAS_UNIT, members: [LINUX_FILE, LAUNCHER_FILE] } });

    const { error } = await runRollJson(makeConfig(fixture.root), { resume: true });

    expect(error).toBeInstanceOf(Exit);
    expect((error as Exit).message).toBe(
      `Release ${releaseId} records release unit ${LAUNCHER}, which .sisyphus/config.json at the release commit no longer declares with the same members`,
    );
    expect((error as Exit).hint).toBe(
      "Restore units in .sisyphus/config.json, or run sis roll --abort if nothing external has started",
    );
    expect(await remoteTags(fixture.remote)).toEqual([]);
  });
});
