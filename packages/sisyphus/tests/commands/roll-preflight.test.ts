import { beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { git, initRepository, isolatedGitEnv, tempDirectoryFactory } from "@r5n/cli-core/testing";
import type { ReleaseBuildConfig } from "../../src/types";
import { runSis } from "../helpers/cli";
import {
  CHANGELOG_FILE,
  commitPaths,
  type Fixture,
  makeConfig,
  PACKAGE_FILE,
  PACKAGE_NAME,
  RELEASE_TAG,
  releaseFixtureFactory,
  STONE_FILE,
} from "../helpers/release-orchestrator";
import { type RollArgs, runRollJson } from "../helpers/roll";

const ORIGINAL_CHANGELOG = "# Changelog\n";
const RELEASE_ARGS = { changelog: true, createRelease: false, npm: false, push: true, tags: true };
const NPM_RELEASE_ARGS = { ...RELEASE_ARGS, npm: true };
const UNREACHABLE_REGISTRY = "http://127.0.0.1:9/";
const STRAY_IGNORED_FILE = ".DS_Store";
const TRACKED_OUTPUT = "packages/foo/index.js";
const STRAY_IGNORED_MESSAGE = "Repository contains 1 ignored build input(s) outside node_modules";
const TRACKED_OUTPUT_MESSAGE = `Declared build output ${TRACKED_OUTPUT} is tracked by Git`;
const ACTIVE_LEDGER = ".git/sisyphus/release/active.json";
const COMMIT_MARKER = ".git/release-commit-attempted";
const EXECUTABLE_MODE = 0o755;
const GITLINK_PATH = "vendor/dependency";
const DRY_RUN_TIMEOUT_MS = 20_000;

function recordCommitAttempts(root: string): void {
  const hooks = join(root, ".git/no-hooks");
  mkdirSync(hooks, { recursive: true });
  writeFileSync(join(hooks, "pre-commit"), `#!/bin/sh\ntouch '${join(root, COMMIT_MARKER)}'\n`);
  chmodSync(join(hooks, "pre-commit"), EXECUTABLE_MODE);
}

async function makePackagePublic(root: string, build: Partial<ReleaseBuildConfig> = {}): Promise<void> {
  const manifest = { name: PACKAGE_NAME, publishConfig: { registry: UNREACHABLE_REGISTRY }, version: "1.0.0" };
  writeFileSync(join(root, PACKAGE_FILE), `${JSON.stringify(manifest, null, 2)}\n`);
  writeFileSync(join(root, ".gitignore"), `${STRAY_IGNORED_FILE}\n`);
  writeFileSync(join(root, TRACKED_OUTPUT), "export {};\n");
  const config = makeConfig(root);
  config.set("release", { ...config.get("release"), build: { ...config.get("release").build, ...build } });
  await commitPaths(root, "publish the package", "-A");
}

type Snapshot = { files: Record<string, string>; head: string; status: string; tags: string };

describe("roll runs every read-only check before changing anything", () => {
  const setupFixture = releaseFixtureFactory();
  const createDependency = tempDirectoryFactory("sisyphus-dependency-");
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setupFixture(true);
    recordCommitAttempts(fixture.root);
  });

  async function addSubmodule(): Promise<void> {
    const dependency = createDependency();
    initRepository(dependency, { commit: "chore: initial" });
    await git(fixture.root, "-c", "protocol.file.allow=always", "submodule", "add", "-q", dependency, GITLINK_PATH);
    await commitPaths(fixture.root, "add a dependency", "-A");
  }

  async function snapshot(): Promise<Snapshot> {
    const files = Object.fromEntries(
      [CHANGELOG_FILE, PACKAGE_FILE, STONE_FILE, ".sisyphus/config.json"].map((file) => [
        file,
        readFileSync(join(fixture.root, file), "utf-8"),
      ]),
    );
    return {
      files,
      head: await git(fixture.root, "rev-parse", "HEAD"),
      status: await git(fixture.root, "status", "--porcelain"),
      tags: await git(fixture.root, "tag", "--list"),
    };
  }

  async function expectUnchanged(before: Snapshot): Promise<void> {
    expect(await snapshot()).toEqual(before);
    expect(existsSync(join(fixture.root, ACTIVE_LEDGER))).toBe(false);
    expect(existsSync(join(fixture.root, COMMIT_MARKER))).toBe(false);
  }

  const refusals: Array<{ name: string; args: Partial<RollArgs>; prepare: () => Promise<void>; message: string }> = [
    {
      args: RELEASE_ARGS,
      message: `Release tags already exist: ${RELEASE_TAG}`,
      name: "an existing release tag",
      prepare: async () => void (await Bun.$`git tag ${RELEASE_TAG}`.quiet()),
    },
    {
      args: RELEASE_ARGS,
      message: "No push remote is configured for branch main",
      name: "a missing push remote",
      prepare: async () => {
        await Bun.$`git config --unset branch.main.remote`.quiet();
        await Bun.$`git remote rename origin upstream`.quiet();
      },
    },
    {
      args: RELEASE_ARGS,
      message: "Cannot push a release from detached HEAD",
      name: "a detached HEAD",
      prepare: async () => void (await Bun.$`git checkout -q --detach`.quiet()),
    },
    {
      args: { ...RELEASE_ARGS, npm: true, push: false, tags: false },
      message: "Repository has uncommitted changes outside the release files",
      name: "an untracked source in an npm release",
      prepare: async () => writeFileSync(join(fixture.root, "packages/foo/untracked.ts"), "export {};\n"),
    },
    {
      args: { ...RELEASE_ARGS, changelog: false, npm: true, push: false, tags: false },
      message: "Invalid release.build.outputs entry: ../outside/**",
      name: "a build output outside the repository",
      prepare: async () => void makeConfig(fixture.root, { outputs: ["../outside/**"] }),
    },
    {
      args: NPM_RELEASE_ARGS,
      message: STRAY_IGNORED_MESSAGE,
      name: "a stray ignored file in an npm release",
      prepare: async () => {
        await makePackagePublic(fixture.root);
        writeFileSync(join(fixture.root, STRAY_IGNORED_FILE), "finder\n");
      },
    },
    {
      args: NPM_RELEASE_ARGS,
      message: TRACKED_OUTPUT_MESSAGE,
      name: "a declared build output that Git tracks in an npm release",
      prepare: () => makePackagePublic(fixture.root, { outputs: [TRACKED_OUTPUT] }),
    },
  ];

  test.each(refusals)("refuses $name before bumping, committing or tagging", async ({ args, message, prepare }) => {
    await prepare();
    const before = await snapshot();

    const { error, reports } = await runRollJson(makeConfig(fixture.root), args);

    if (!(error instanceof Exit)) throw new Error(`Expected an Exit, got ${String(error)}`);
    expect(error.message).toBe(message);
    expect(reports[0]).toMatchObject({ error: { message }, releaseCommit: null, status: "failed" });
    await expectUnchanged(before);
  });

  test("a dry run reports every failing check as a blocker and exits 1", async () => {
    await Bun.$`git tag ${RELEASE_TAG}`.quiet();
    await Bun.$`git checkout -q --detach`.quiet();
    const before = await snapshot();

    const { error, exitCode, reports } = await runRollJson(makeConfig(fixture.root), { ...RELEASE_ARGS, dryRun: true });

    expect(error).toBeNull();
    expect(exitCode).toBe(1);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      blockers: [
        { hint: expect.any(String), message: `Release tags already exist: ${RELEASE_TAG}` },
        { hint: expect.any(String), message: "Cannot push a release from detached HEAD" },
      ],
      mode: "dry-run",
      status: "blocked",
    });
    await expectUnchanged(before);
  });

  test("a dry run of an npm release reports ignored build inputs and tracked build outputs", async () => {
    await makePackagePublic(fixture.root, { outputs: [TRACKED_OUTPUT] });
    writeFileSync(join(fixture.root, STRAY_IGNORED_FILE), "finder\n");
    const before = await snapshot();

    const { error, exitCode, reports } = await runRollJson(makeConfig(fixture.root), {
      ...NPM_RELEASE_ARGS,
      dryRun: true,
    });

    expect(error).toBeNull();
    expect(exitCode).toBe(1);
    expect(reports[0]).toMatchObject({
      blockers: [
        { hint: expect.any(String), message: TRACKED_OUTPUT_MESSAGE },
        { hint: expect.stringContaining(STRAY_IGNORED_FILE), message: STRAY_IGNORED_MESSAGE },
      ],
      mode: "dry-run",
      status: "blocked",
    });
    await expectUnchanged(before);
  });

  test("a dry run reports a blocker shared by several checks once", async () => {
    await makePackagePublic(fixture.root, { command: [], outputs: [TRACKED_OUTPUT] });

    const { exitCode, reports } = await runRollJson(makeConfig(fixture.root), { ...NPM_RELEASE_ARGS, dryRun: true });

    expect(exitCode).toBe(1);
    expect(reports[0]?.blockers).toEqual([
      { hint: expect.any(String), message: "release.build.outputs is declared but no build command runs" },
    ]);
  });

  const uninitialisedGitlinks = [
    {
      name: "a deinitialised submodule",
      outputs: [],
      uninitialise: async () => void (await git(fixture.root, "submodule", "deinit", "-q", "-f", GITLINK_PATH)),
    },
    {
      name: "an empty .git directory at a gitlink and declared build outputs",
      outputs: ["packages/*/dist/**"],
      uninitialise: async () => {
        rmSync(join(fixture.root, GITLINK_PATH, ".git"));
        mkdirSync(join(fixture.root, GITLINK_PATH, ".git"));
      },
    },
  ];

  test.each(uninitialisedGitlinks)(
    "a dry run of an npm release with $name terminates with the real roll's refusal",
    async ({ outputs, uninitialise }) => {
      await makePackagePublic(fixture.root, { outputs });
      await addSubmodule();
      await uninitialise();

      const { exitCode, stdout } = await runSis(["roll", "--dry-run", "--npm", "--json"], {
        cwd: fixture.root,
        env: isolatedGitEnv(),
        timeoutMs: DRY_RUN_TIMEOUT_MS,
      });

      expect(exitCode).toBe(1);
      expect(JSON.parse(stdout)).toMatchObject({
        blockers: [{ message: `Release source gitlink is not initialized: ${GITLINK_PATH}` }],
        status: "blocked",
      });
    },
  );

  test("a dry run whose checks pass is planned and exits 0", async () => {
    const before = await snapshot();

    const { error, exitCode, reports } = await runRollJson(makeConfig(fixture.root), { ...RELEASE_ARGS, dryRun: true });

    expect(error).toBeNull();
    expect(exitCode).toBeUndefined();
    expect(reports[0]).toMatchObject({ mode: "dry-run", status: "planned" });
    expect(reports[0]?.blockers).toBeUndefined();
    await expectUnchanged(before);
  });
});

describe("roll --dry-run changelogs", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setupFixture(true);
  });

  test("reports the changelog entry each file would receive without writing it", async () => {
    const { error, reports } = await runRollJson(makeConfig(fixture.root), { ...RELEASE_ARGS, dryRun: true });

    expect(error).toBeNull();
    const report = reports[0] as Record<string, unknown> & { changelogs: { entry: string; file: string }[] };
    expect(report).toMatchObject({ mode: "dry-run", status: "planned" });
    expect(report).not.toHaveProperty("preview");
    const generated = report.changelogs.find((changelog) => changelog.file === CHANGELOG_FILE);
    expect(generated?.entry).toContain("1.0.1");
    expect(generated?.entry).not.toContain("# Changelog");
    expect(readFileSync(join(fixture.root, CHANGELOG_FILE), "utf-8")).toBe(ORIGINAL_CHANGELOG);
    expect(await git(fixture.root, "status", "--porcelain", "--untracked-files=all")).toBe("");
  });

  test("reports no changelogs when changelog generation is off", async () => {
    const { error, reports } = await runRollJson(makeConfig(fixture.root), {
      ...RELEASE_ARGS,
      changelog: false,
      dryRun: true,
    });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ changelogs: [], mode: "dry-run", status: "planned" });
  });

  test("a blocked dry run still reports the changelog entries", async () => {
    await git(fixture.root, "tag", RELEASE_TAG);

    const { error, exitCode, reports } = await runRollJson(makeConfig(fixture.root), { ...RELEASE_ARGS, dryRun: true });

    expect(error).toBeNull();
    expect(exitCode).toBe(1);
    const report = reports[0] as { changelogs?: { file: string }[]; status: string };
    expect(report.status).toBe("blocked");
    expect(report.changelogs?.map((changelog) => changelog.file)).toContain(CHANGELOG_FILE);
    expect(readFileSync(join(fixture.root, CHANGELOG_FILE), "utf-8")).toBe(ORIGINAL_CHANGELOG);
  });

  test.each(["preview", "previewed"])("the release report has no %s value", async (value) => {
    const { reports } = await runRollJson(makeConfig(fixture.root), { ...RELEASE_ARGS, dryRun: true });

    expect(JSON.stringify(reports[0])).not.toContain(`"${value}"`);
  });

  test("CLI dry run prints only the release report with its changelogs", async () => {
    const result = await runSis(["roll", "--dry-run", "--json", "--changelog", "--no-npm", "--no-create-release"], {
      cwd: fixture.root,
      env: isolatedGitEnv(),
    });

    const report = JSON.parse(result.stdout) as { changelogs: { entry: string; file: string }[]; mode: string };
    expect(report.mode).toBe("dry-run");
    expect(report.changelogs.map((changelog) => changelog.file)).toContain(CHANGELOG_FILE);
    expect(readFileSync(join(fixture.root, CHANGELOG_FILE), "utf-8")).toBe(ORIGINAL_CHANGELOG);
  });
});
