import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ConfigManager } from "@r5n/cli-core";
import { SISYPHUS_DEFAULT_CONFIG } from "../../src/constants";
import { Package, Stone } from "../../src/domain";
import {
  hashReleasePlan,
  hashReleaseSource,
  PackageUpdater,
  ReleaseOrchestrator,
  StoneManager,
  WorkspaceScanner,
} from "../../src/services";
import { ReleaseLedger } from "../../src/services/release-ledger";
import type { SisyphusConfig } from "../../src/types";
import { type NpmRegistryServer, serveNpmRegistry } from "../helpers/npm-registry";
import { type RollArgs, runRoll, runRollJson } from "../helpers/roll";

const PACKAGE_NAME = "@fixture/foo";
const PACKAGE_FILE = "packages/foo/package.json";
const STONE_ID = "0001-rollsafe";
const STONE_FILE = `.sisyphus/stones/${STONE_ID}.json`;
const RELEASE_TAG = `${PACKAGE_NAME}@1.0.1`;
const PREVIOUS_LAST_STONE = { commit: "previous-baseline", date: "2026-01-02T03:04:05.000Z" };
const LEDGER_SENTINEL = "invalid-ledger-must-not-be-loaded-or-changed\n";
const HTTP_SERVER_ERROR = 500;

async function gitText(root: string, args: string[]): Promise<string> {
  const result = await Bun.$`git ${args}`.cwd(root).quiet();
  return result.stdout.toString().trim();
}

async function rejectEveryRequest(request: Request): Promise<Response> {
  await request.arrayBuffer();
  return Response.json({ ok: false }, { status: HTTP_SERVER_ERROR });
}

const CLI_PATH = join(import.meta.dir, "../../src/cli.ts");

async function runCli(cwd: string, args: string[]) {
  const child = Bun.spawn([process.execPath, CLI_PATH, ...args], {
    cwd,
    stderr: "pipe",
    stdin: "ignore",
    stdout: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stderr, stdout };
}

function tagReleaseAfterCommit(root: string): void {
  const hooksDirectory = join(root, ".git/no-hooks");
  const hookPath = join(hooksDirectory, "post-commit");
  mkdirSync(hooksDirectory, { recursive: true });
  writeFileSync(hookPath, `#!/bin/sh\ngit tag '${RELEASE_TAG}' HEAD~1\n`);
  chmodSync(hookPath, 0o755);
}

async function addPushRemote(root: string): Promise<string> {
  const remote = mkdtempSync(join(tmpdir(), "sisyphus-roll-command-remote-"));
  await Bun.$`git init -q --bare`.cwd(remote).quiet();
  await Bun.$`git remote add origin ${remote}`.cwd(root).quiet();
  return remote;
}

function writeLedgerSentinel(root: string): string {
  const releaseDirectory = join(root, ".git/sisyphus/release");
  const activeLedger = join(releaseDirectory, "active.json");
  mkdirSync(releaseDirectory, { recursive: true });
  writeFileSync(activeLedger, LEDGER_SENTINEL);
  return activeLedger;
}

describe("RollCommand release metadata", () => {
  const originalCwd = process.cwd();
  let config: ConfigManager<SisyphusConfig>;
  let registry: NpmRegistryServer | undefined;
  let remotes: string[] = [];
  let root: string;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "sisyphus-roll-command-"));
    mkdirSync(join(root, "packages/foo"), { recursive: true });
    writeFileSync(
      join(root, "package.json"),
      `${JSON.stringify({ name: "fixture-root", private: true, version: "0.0.0", workspaces: ["packages/*"] }, null, 2)}\n`,
    );
    writeFileSync(
      join(root, PACKAGE_FILE),
      `${JSON.stringify({ name: PACKAGE_NAME, private: true, version: "1.0.0" }, null, 2)}\n`,
    );

    const configData = structuredClone(SISYPHUS_DEFAULT_CONFIG);
    configData.changelog.generate = false;
    configData.lastStone = { ...PREVIOUS_LAST_STONE };
    configData.release = { ...configData.release, createRelease: false, npm: false, push: false, tags: false };
    config = new ConfigManager<SisyphusConfig>(join(root, ".sisyphus/config.json"), configData);
    config.save(configData);

    process.chdir(root);
    const manager = new StoneManager(config);
    await manager.save(Stone.fromJson({ id: STONE_ID, message: "fix: roll", patch: [PACKAGE_NAME] }));

    await Bun.$`git init -q -b main`.cwd(root).quiet();
    await Bun.$`git config user.email committer@test.local`.cwd(root).quiet();
    await Bun.$`git config user.name "Test Committer"`.cwd(root).quiet();
    await Bun.$`git config commit.gpgsign false`.cwd(root).quiet();
    await Bun.$`git config tag.gpgSign false`.cwd(root).quiet();
    await Bun.$`git config core.hooksPath ${join(root, ".git/no-hooks")}`.cwd(root).quiet();
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m init`.cwd(root).quiet();
  });

  afterEach(() => {
    registry?.stop();
    registry = undefined;
    process.chdir(originalCwd);
    rmSync(root, { force: true, recursive: true });
    for (const remote of remotes) rmSync(remote, { force: true, recursive: true });
    remotes = [];
  });

  test("preserves JSON formatting in the release commit without Git hooks", async () => {
    const configPath = join(root, ".sisyphus/config.json");
    const original = `${JSON.stringify(config.getAll(), null, 2)}\n`
      .replace(
        JSON.stringify(PREVIOUS_LAST_STONE, null, 2).replaceAll("\n", "\n  "),
        `{ "commit": "${PREVIOUS_LAST_STONE.commit}", "date": "${PREVIOUS_LAST_STONE.date}" }`,
      )
      .replace('[\n    "0001-rollsafe"\n  ]', '["0001-rollsafe"]');
    writeFileSync(configPath, original);
    await Bun.$`git add .sisyphus/config.json`.quiet();
    await Bun.$`git commit -q -m "format release config"`.quiet();
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    await runRoll(config);

    const committed = (await Bun.$`git show HEAD:.sisyphus/config.json`.quiet()).stdout.toString();
    const released = JSON.parse(committed) as SisyphusConfig;
    expect(committed).toBe(
      original
        .replace('["0001-rollsafe"]', "[]")
        .replace(PREVIOUS_LAST_STONE.commit, released.lastStone.commit)
        .replace(PREVIOUS_LAST_STONE.date, released.lastStone.date),
    );
    expect(released.lastStone.commit).toBe(baseline);
    expect(readFileSync(configPath, "utf8")).toBe(committed);
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
  });

  test("commits the pre-release baseline marker and leaves the exact config clean", async () => {
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    await runRoll(config);

    const releaseHead = await gitText(root, ["rev-parse", "HEAD"]);
    const configText = readFileSync(join(root, ".sisyphus/config.json"), "utf-8");
    const committedConfig = (await Bun.$`git show HEAD:.sisyphus/config.json`.cwd(root).quiet()).stdout.toString();
    const releasedConfig = JSON.parse(configText) as SisyphusConfig;

    expect(releaseHead).not.toBe(baseline);
    expect(releasedConfig.lastStone.commit).toBe(baseline);
    expect(Number.isNaN(Date.parse(releasedConfig.lastStone.date))).toBe(false);
    expect(releasedConfig.stones).toEqual([]);
    expect(committedConfig).toBe(configText);
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
    expect(existsSync(join(root, STONE_FILE))).toBe(false);
  });

  test("restores the exact previous marker, stones, files, and clean index on reversible failure", async () => {
    tagReleaseAfterCommit(root);
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);
    const originalConfig = readFileSync(join(root, ".sisyphus/config.json"), "utf-8");
    const originalPackage = readFileSync(join(root, PACKAGE_FILE), "utf-8");
    const originalStone = readFileSync(join(root, STONE_FILE), "utf-8");

    await expect(runRoll(config, { tags: true })).rejects.toThrow(`Failed to create tag ${RELEASE_TAG}`);

    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(readFileSync(join(root, ".sisyphus/config.json"), "utf-8")).toBe(originalConfig);
    expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toBe(originalPackage);
    expect(readFileSync(join(root, STONE_FILE), "utf-8")).toBe(originalStone);
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
  });

  test("rolls back release-generated files when the commit hook fails", async () => {
    const hooksDirectory = join(root, ".git/no-hooks");
    const hookPath = join(hooksDirectory, "pre-commit");
    mkdirSync(hooksDirectory, { recursive: true });
    writeFileSync(hookPath, "#!/bin/sh\nexit 1\n");
    chmodSync(hookPath, 0o755);
    remotes.push(await addPushRemote(root));
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);
    const originalConfig = readFileSync(join(root, ".sisyphus/config.json"), "utf-8");
    const originalPackage = readFileSync(join(root, PACKAGE_FILE), "utf-8");
    const originalStone = readFileSync(join(root, STONE_FILE), "utf-8");

    await expect(runRoll(config, { push: true })).rejects.toThrow("Failed to create commit");

    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(readFileSync(join(root, ".sisyphus/config.json"), "utf-8")).toBe(originalConfig);
    expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toBe(originalPackage);
    expect(readFileSync(join(root, STONE_FILE), "utf-8")).toBe(originalStone);
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
    expect(await ReleaseLedger.loadActive(root)).toBeNull();
  });

  test("preserves release-owned files when a failing commit hook edits them", async () => {
    const hooksDirectory = join(root, ".git/no-hooks");
    const hookPath = join(hooksDirectory, "pre-commit");
    mkdirSync(hooksDirectory, { recursive: true });
    writeFileSync(hookPath, `#!/bin/sh\nprintf '\\nHOOK_EDIT\\n' >> ${PACKAGE_FILE}\nexit 1\n`);
    chmodSync(hookPath, 0o755);
    remotes.push(await addPushRemote(root));

    await expect(runRoll(config, { push: true })).rejects.toThrow(
      "Release failed and rollback could not be completed; local release state was preserved",
    );

    expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toContain("HOOK_EDIT");
    expect(await ReleaseLedger.loadActive(root)).not.toBeNull();
  });

  test("no-commit release leaves lastStone metadata unchanged", async () => {
    await runRoll(config, { noCommit: true });

    const releasedConfig = JSON.parse(readFileSync(join(root, ".sisyphus/config.json"), "utf-8")) as SisyphusConfig;
    expect(releasedConfig.lastStone).toEqual(PREVIOUS_LAST_STONE);
  });

  test("preserves the committed baseline marker after the npm boundary is crossed", async () => {
    writeFileSync(
      join(root, PACKAGE_FILE),
      `${JSON.stringify(
        {
          name: PACKAGE_NAME,
          private: false,
          scripts: { build: "bun -e 'void 0'", "package:prepare": "bun -e 'void 0'" },
          version: "1.0.0",
        },
        null,
        2,
      )}\n`,
    );
    await Bun.$`git add ${PACKAGE_FILE}`.cwd(root).quiet();
    await Bun.$`git commit -q -m "make package publishable"`.cwd(root).quiet();
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    registry = serveNpmRegistry(root, rejectEveryRequest);

    await expect(runRoll(config, { npm: true })).rejects.toThrow("Release incomplete after npm publication began");

    const releaseHead = await gitText(root, ["rev-parse", "HEAD"]);
    const configText = readFileSync(join(root, ".sisyphus/config.json"), "utf-8");
    const committedConfig = (await Bun.$`git show HEAD:.sisyphus/config.json`.cwd(root).quiet()).stdout.toString();
    const releasedConfig = JSON.parse(configText) as SisyphusConfig;

    expect(releaseHead).not.toBe(baseline);
    expect(releasedConfig.lastStone.commit).toBe(baseline);
    expect(releasedConfig.lastStone).not.toEqual(PREVIOUS_LAST_STONE);
    expect(committedConfig).toBe(configText);
    expect(existsSync(join(root, STONE_FILE))).toBe(false);
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
  });

  test("preserves the recovery ledger when a package build moves HEAD", async () => {
    writeFileSync(
      join(root, PACKAGE_FILE),
      `${JSON.stringify(
        {
          name: PACKAGE_NAME,
          private: false,
          scripts: { build: 'git commit -q --allow-empty -m "build moved head"', "package:prepare": "bun -e 'void 0'" },
          version: "1.0.0",
        },
        null,
        2,
      )}\n`,
    );
    await Bun.$`git add ${PACKAGE_FILE}`.cwd(root).quiet();
    await Bun.$`git commit -q -m "make package move head"`.cwd(root).quiet();
    registry = serveNpmRegistry(root, rejectEveryRequest);

    await expect(runRoll(config, { npm: true })).rejects.toThrow(
      "Release failed and rollback could not be completed; local release state was preserved",
    );

    const active = await ReleaseLedger.loadActive(root);
    const head = await gitText(root, ["rev-parse", "HEAD"]);
    expect(active?.data.releaseCommit).toBeDefined();
    expect(active?.data.releaseCommit).not.toBe(head);
    expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toContain('"version": "1.0.1"');
    expect(existsSync(join(root, STONE_FILE))).toBe(false);
  });

  test("rejects a traversal-shaped stone during the full roll path before changing packages", async () => {
    rmSync(join(root, STONE_FILE));
    config.set("stones", []);
    writeFileSync(join(root, ".sisyphus/stones/...json"), '{"id":"..","message":"unsafe"}\n');
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "add unsafe stone fixture"`.cwd(root).quiet();
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);
    const originalPackage = readFileSync(join(root, PACKAGE_FILE), "utf-8");

    await expect(runRoll(config)).rejects.toThrow('Invalid stone ID ".."');

    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toBe(originalPackage);
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
  });

  test("rejects a semver-shaped npm dist-tag before creating a release ledger", async () => {
    config.set("tag", "1.2.3");
    await Bun.$`git add .sisyphus/config.json`.cwd(root).quiet();
    await Bun.$`git commit -q -m "configure invalid npm tag"`.cwd(root).quiet();

    await expect(runRoll(config, { npm: true })).rejects.toThrow("Invalid npm dist-tag");

    expect(await ReleaseLedger.loadActive(root)).toBeNull();
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
    expect(JSON.parse(readFileSync(join(root, PACKAGE_FILE), "utf-8")).version).toBe("1.0.0");
  });

  test("rejects normal-roll-only flags in publish-only mode before checking the ledger", async () => {
    const cases: Array<[Partial<RollArgs>, string]> = [
      [{ changelog: true }, "--changelog"],
      [{ noCommit: true }, "--no-commit"],
      [{ preview: true }, "--preview"],
      [{ push: true }, "--push"],
    ];
    const activeLedger = writeLedgerSentinel(root);
    const assertNoActiveRelease = spyOn(ReleaseOrchestrator, "assertNoActiveRelease");

    try {
      for (const [args, flag] of cases) {
        await expect(runRoll(config, { ...args, publishOnly: true })).rejects.toThrow(
          `--publish-only cannot be combined with ${flag}`,
        );
      }

      expect(assertNoActiveRelease).not.toHaveBeenCalled();
      expect(readFileSync(activeLedger, "utf-8")).toBe(LEDGER_SENTINEL);
      expect(existsSync(join(root, STONE_FILE))).toBe(true);
      expect(JSON.parse(readFileSync(join(root, PACKAGE_FILE), "utf-8")).version).toBe("1.0.0");
    } finally {
      assertNoActiveRelease.mockRestore();
    }
  });

  test("CLI rejects every resume operation flag before reading or changing an active ledger", async () => {
    const cases: Array<[string, string]> = [
      ["--changelog", "--changelog"],
      ["--no-changelog", "--changelog"],
      ["--create-release", "--create-release"],
      ["--no-create-release", "--create-release"],
      ["--dry-run", "--dry-run"],
      ["--no-dry-run", "--dry-run"],
      ["--noCommit", "--no-commit"],
      ["--npm", "--npm"],
      ["--no-npm", "--npm"],
      ["--preview", "--preview"],
      ["--publish-only", "--publish-only"],
      ["--push", "--push"],
      ["--no-push", "--push"],
      ["--tags", "--tags"],
      ["--no-tags", "--tags"],
    ];
    const activeLedger = writeLedgerSentinel(root);
    const originalConfig = readFileSync(join(root, ".sisyphus/config.json"), "utf-8");
    const originalPackage = readFileSync(join(root, PACKAGE_FILE), "utf-8");
    const originalStone = readFileSync(join(root, STONE_FILE), "utf-8");
    const cliPath = join(import.meta.dir, "../../src/cli.ts");

    for (const [argument, flag] of cases) {
      const subprocess = Bun.spawn([process.execPath, cliPath, "roll", "--resume", argument], {
        cwd: root,
        stderr: "pipe",
        stdin: "ignore",
        stdout: "pipe",
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(subprocess.stdout).text(),
        new Response(subprocess.stderr).text(),
        subprocess.exited,
      ]);

      expect(exitCode).not.toBe(0);
      expect(`${stdout}\n${stderr}`).toContain(`--resume cannot be combined with ${flag}`);
      expect(readFileSync(activeLedger, "utf-8")).toBe(LEDGER_SENTINEL);
      expect(readFileSync(join(root, ".sisyphus/config.json"), "utf-8")).toBe(originalConfig);
      expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toBe(originalPackage);
      expect(readFileSync(join(root, STONE_FILE), "utf-8")).toBe(originalStone);
    }
  });

  async function preparePublishOnlyRelease(): Promise<void> {
    const manager = new StoneManager(config);
    const stones = await manager.list();
    const timestamp = await manager.archive(stones);
    writeFileSync(
      join(root, PACKAGE_FILE),
      `${JSON.stringify({ name: PACKAGE_NAME, private: true, version: "1.0.1" }, null, 2)}\n`,
    );
    const sourceHash = await hashReleaseSource(config.get("sisyphusDir"));
    const plan = {
      packages: { [PACKAGE_NAME]: { newVersion: "1.0.1", oldVersion: "1.0.0" } },
      sourceHash,
      stoneIds: [STONE_ID],
      timestamp,
    };
    config.set("currentRelease", {
      ...plan,
      planHash: hashReleasePlan(
        plan,
        stones.map((stone) => stone.toJson()),
      ),
    });
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "prepare publish-only release"`.cwd(root).quiet();
  }

  test("publish-only binds currentRelease packages to the complete archived release plan", async () => {
    await preparePublishOnlyRelease();

    await expect(runRoll(config, { dryRun: true, publishOnly: true, tags: true })).resolves.toBe(1);
    remotes.push(await addPushRemote(root));
    await expect(runRoll(config, { dryRun: true, publishOnly: true, tags: true })).resolves.toBeUndefined();

    await expect(runRoll(config, { dryRun: true, publishOnly: true })).rejects.toThrow(
      "Nothing to publish: npm, tags, and provider release are all disabled",
    );

    const currentRelease = config.get("currentRelease");
    if (!currentRelease) throw new Error("Expected currentRelease");
    config.set("currentRelease", { ...currentRelease, packages: {} });

    await expect(runRoll(config, { dryRun: true, publishOnly: true, tags: true })).rejects.toThrow(
      "Prepared release plan has changed",
    );
  });

  test("publish-only preserves workspace edges when validating archived prerelease graduation", async () => {
    writeFileSync(
      join(root, PACKAGE_FILE),
      `${JSON.stringify({ name: PACKAGE_NAME, private: true, version: "1.0.0-beta.1" }, null, 2)}\n`,
    );
    const dependentName = "@fixture/bar";
    mkdirSync(join(root, "packages/bar"), { recursive: true });
    writeFileSync(
      join(root, "packages/bar/package.json"),
      `${JSON.stringify(
        {
          dependencies: { [PACKAGE_NAME]: "workspace:*" },
          name: dependentName,
          private: true,
          version: "2.0.0-beta.2",
        },
        null,
        2,
      )}\n`,
    );
    const manager = new StoneManager(config);
    const stone = Stone.fromJson({
      dependency: [dependentName],
      id: STONE_ID,
      message: "Graduate the dependency chain",
      patch: [PACKAGE_NAME],
    });
    await manager.save(stone);
    const { packages } = await WorkspaceScanner.scan();
    const planned = Package.applyStone(stone, packages);
    expect(planned.map((pkg) => pkg.newVersion)).toEqual(["1.0.0", "2.0.0"]);
    await new PackageUpdater().updateAll(planned);
    const timestamp = await manager.archive([stone]);
    await Bun.$`git add -A`.cwd(root).quiet();
    const sourceHash = await hashReleaseSource(".sisyphus");
    const plan = {
      packages: Object.fromEntries(
        planned.map((pkg) => [pkg.name, { newVersion: pkg.newVersion as string, oldVersion: pkg.version }]),
      ),
      sourceHash,
      stoneIds: [stone.id],
      timestamp,
    };
    config.set("currentRelease", { ...plan, planHash: hashReleasePlan(plan, [stone.toJson()]) });
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "prepare graduating release"`.cwd(root).quiet();
    remotes.push(await addPushRemote(root));

    await expect(runRoll(config, { dryRun: true, publishOnly: true, tags: true })).resolves.toBeUndefined();
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
  });

  test("rejects mixed known and unknown stone packages before changing the release", async () => {
    const manager = new StoneManager(config);
    await manager.save(
      Stone.fromJson({ id: STONE_ID, message: "Release renamed package", patch: [PACKAGE_NAME, "@fixture/gone"] }),
    );
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "record stale package reference"`.cwd(root).quiet();
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    await expect(runRoll(config)).rejects.toThrow("Pending stones reference unknown packages: @fixture/gone");
    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(await gitText(root, ["status", "--porcelain"])).toBe("");
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
  });

  test("non-TTY roll without --yes refuses before changing anything", async () => {
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);
    const result = await runCli(root, ["roll"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("A non-interactive release requires --yes");
    expect(result.stderr).not.toContain("Proceed with release?");
    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
  });

  test("non-TTY publish-only without --yes refuses before creating tags", async () => {
    await preparePublishOnlyRelease();
    remotes.push(await addPushRemote(root));
    await expect(runRoll(config, { dryRun: true, publishOnly: true, tags: true })).resolves.toBeUndefined();

    const result = await runCli(root, ["roll", "--publish-only", "--tags"]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("A non-interactive release requires --yes");
    expect(await gitText(root, ["tag", "--list"])).toBe("");
  });

  test("rejects preview combined with dryRun before touching the workspace", async () => {
    const originalPackage = readFileSync(join(root, PACKAGE_FILE), "utf-8");

    await expect(runRoll(config, { dryRun: true, preview: true })).rejects.toThrow(
      "--preview cannot be combined with --dry-run",
    );

    expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toBe(originalPackage);
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
  });

  test("rejects explicit release flags combined with --noCommit", async () => {
    await expect(runRoll(config, { createRelease: true, noCommit: true, push: true, tags: true })).rejects.toThrow(
      "--no-commit cannot be combined with --create-release, --push, --tags",
    );
    await expect(runRoll(config, { noCommit: true, tags: true })).rejects.toThrow(
      "--no-commit cannot be combined with --tags",
    );
    expect(existsSync(join(root, STONE_FILE))).toBe(true);

    await expect(runRoll(config, { noCommit: true, tags: false })).resolves.toBeUndefined();
  });

  test("--json failure after a rollback does not report the discarded commit or ledger", async () => {
    tagReleaseAfterCommit(root);
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    const { error, reports } = await runRollJson(config, { tags: true });

    expect(error).toBeInstanceOf(Error);
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ releaseCommit: null, releaseId: null, status: "failed" });
    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(await ReleaseLedger.loadActive(root)).toBeNull();
  });

  test("restores hand-formatted config and stone bytes exactly on reversible failure", async () => {
    const configPath = join(root, ".sisyphus/config.json");
    const parsedConfig = JSON.parse(readFileSync(configPath, "utf-8")) as SisyphusConfig;
    const customConfigText = `${JSON.stringify({ ...parsedConfig, tag: parsedConfig.tag }, null, 4)}\n`;
    writeFileSync(configPath, customConfigText);
    const stonePath = join(root, STONE_FILE);
    const customStoneText = `${JSON.stringify(JSON.parse(readFileSync(stonePath, "utf-8")))}\n`;
    writeFileSync(stonePath, customStoneText);
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "hand-format sisyphus metadata"`.cwd(root).quiet();
    tagReleaseAfterCommit(root);
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);
    const handFormattedConfig = new ConfigManager<SisyphusConfig>(configPath, structuredClone(SISYPHUS_DEFAULT_CONFIG));

    await expect(runRoll(handFormattedConfig, { tags: true })).rejects.toThrow(`Failed to create tag ${RELEASE_TAG}`);

    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(readFileSync(configPath, "utf-8")).toBe(customConfigText);
    expect(readFileSync(stonePath, "utf-8")).toBe(customStoneText);
    expect(await gitText(root, ["status", "--porcelain", "--", ".sisyphus/"])).toBe("");
  });

  test("rejects abort combined with any other release flag", async () => {
    const cases: Array<[Partial<RollArgs>, string]> = [
      [{ changelog: true }, "--changelog"],
      [{ createRelease: false }, "--create-release"],
      [{ dryRun: true }, "--dry-run"],
      [{ noCommit: true }, "--no-commit"],
      [{ npm: true }, "--npm"],
      [{ preview: true }, "--preview"],
      [{ publishOnly: true }, "--publish-only"],
      [{ push: false }, "--push"],
      [{ resume: true }, "--resume"],
      [{ tags: true }, "--tags"],
    ];

    for (const [args, flag] of cases) {
      await expect(runRoll(config, { ...args, abort: true })).rejects.toThrow(
        `--abort cannot be combined with ${flag}`,
      );
    }

    expect(existsSync(join(root, STONE_FILE))).toBe(true);
  });

  test("abort without an incomplete release fails closed", async () => {
    await expect(runRoll(config, { abort: true })).rejects.toThrow("No incomplete release found");
  });

  test("abort removes a planned ledger with no external progress", async () => {
    const ledger = await ReleaseLedger.create({
      options: {
        changelog: false,
        createRelease: false,
        dryRun: false,
        npm: false,
        npmTag: "latest",
        publishOnly: false,
        push: false,
        tags: false,
      },
      packages: [{ file: PACKAGE_FILE, isPrivate: true, name: PACKAGE_NAME, newVersion: "1.0.1", oldVersion: "1.0.0" }],
      stones: [],
    });
    expect(ledger.phase).toBe("planned");
    expect(await ReleaseLedger.loadActive(root)).not.toBeNull();

    await runRoll(config, { abort: true });

    expect(await ReleaseLedger.loadActive(root)).toBeNull();
  });

  test("abort refuses once an external operation has started", async () => {
    const ledger = await ReleaseLedger.create({
      options: {
        changelog: false,
        createRelease: false,
        dryRun: false,
        npm: true,
        npmTag: "latest",
        publishOnly: false,
        push: false,
        tags: false,
      },
      packages: [
        { file: PACKAGE_FILE, isPrivate: false, name: PACKAGE_NAME, newVersion: "1.0.1", oldVersion: "1.0.0" },
      ],
      stones: [],
    });
    const artifactPath = join(root, "artifact.tgz");
    writeFileSync(artifactPath, "artifact-bytes");
    await ledger.setArtifact(PACKAGE_NAME, artifactPath);
    await ledger.markNpm(PACKAGE_NAME, "started");

    await expect(runRoll(config, { abort: true })).rejects.toThrow("already performed external operations");

    expect(await ReleaseLedger.loadActive(root)).not.toBeNull();
  });

  test("skips ignored-only stones without failing and keeps them on disk", async () => {
    config.set("ignore", [PACKAGE_NAME]);
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    await expect(runRoll(config)).resolves.toBeUndefined();

    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
    expect(JSON.parse(readFileSync(join(root, PACKAGE_FILE), "utf-8")).version).toBe("1.0.0");
  });

  test("--json reports an ignored-only release as planned with the warning", async () => {
    config.set("ignore", [PACKAGE_NAME]);

    const { error, reports } = await runRollJson(config);

    expect(error).toBeNull();
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({ packages: [], published: false, status: "planned", stones: [STONE_ID] });
    expect(reports[0]?.warnings).toContain("Pending stones reference only ignored packages");
    expect(reports[0]?.warnings).toContain(`Excluded by config.ignore: ${PACKAGE_NAME}`);
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
  });

  test("an ignored-only stone with a different prerelease tag no longer blocks the release", async () => {
    config.set("ignore", ["@fixture/ghost"]);
    const manager = new StoneManager(config);
    await manager.save(
      Stone.fromJson({ id: "0002-ignored", message: "feat: ghost", patch: ["@fixture/ghost"], tag: "beta" }),
    );
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "add ignored stone"`.cwd(root).quiet();
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    await expect(runRoll(config)).resolves.toBeUndefined();

    expect(await gitText(root, ["rev-parse", "HEAD"])).not.toBe(baseline);
    expect(JSON.parse(readFileSync(join(root, PACKAGE_FILE), "utf-8")).version).toBe("1.0.1");
    expect(existsSync(join(root, STONE_FILE))).toBe(false);
  });

  test("names the stale packages when stones reference only unknown packages", async () => {
    rmSync(join(root, STONE_FILE));
    config.set("stones", []);
    const manager = new StoneManager(config);
    await manager.save(Stone.fromJson({ id: "0003-ghost", message: "feat: ghost", patch: ["@fixture/ghost"] }));

    await expect(runRoll(config)).rejects.toThrow("Pending stones reference unknown packages: @fixture/ghost");

    expect(JSON.parse(readFileSync(join(root, PACKAGE_FILE), "utf-8")).version).toBe("1.0.0");
  });

  test("--json refuses to release without --yes and reports the refusal", async () => {
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    const result = await runCli(root, ["roll", "--json"]);

    expect(result.exitCode).toBe(2);
    const report = JSON.parse(result.stdout);
    expect(report.status).toBe("failed");
    expect(report.error.message).toBe("--json requires --yes");
    expect(await gitText(root, ["rev-parse", "HEAD"])).toBe(baseline);
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
    expect(JSON.parse(readFileSync(join(root, PACKAGE_FILE), "utf-8")).version).toBe("1.0.0");
  });

  test("--json --yes releases and prints exactly the report on stdout", async () => {
    const baseline = await gitText(root, ["rev-parse", "HEAD"]);

    const result = await runCli(root, ["roll", "--json", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).status).toBe("completed");
    expect(await gitText(root, ["rev-parse", "HEAD"])).not.toBe(baseline);
    expect(existsSync(join(root, STONE_FILE))).toBe(false);
  });

  test("--json surfaces ignore-exclusion warnings in the report", async () => {
    config.set("ignore", ["@fixture/ghost"]);
    rmSync(join(root, STONE_FILE));
    config.set("stones", []);
    const manager = new StoneManager(config);
    await manager.save(
      Stone.fromJson({ id: "0004-mixed", message: "fix: mixed", patch: [PACKAGE_NAME, "@fixture/ghost"] }),
    );
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "record mixed stone"`.cwd(root).quiet();
    const { reports } = await runRollJson(config, { dryRun: true });
    const report = reports[0] as { status: string; warnings: string[]; packages: { name: string }[] };

    expect(report.status).toBe("planned");
    expect(report.warnings).toEqual(["Excluded by config.ignore: @fixture/ghost"]);
    expect(report.packages.map((pkg: { name: string }) => pkg.name)).toEqual([PACKAGE_NAME]);
  });

  test("--json dry-run of a mixed-channel release reports the plan as blocked with the reason", async () => {
    writeFileSync(
      join(root, PACKAGE_FILE),
      `${JSON.stringify({ name: PACKAGE_NAME, private: false, version: "1.0.0" }, null, 2)}\n`,
    );
    mkdirSync(join(root, "packages/bar"), { recursive: true });
    writeFileSync(
      join(root, "packages/bar/package.json"),
      `${JSON.stringify({ name: "@fixture/bar", private: false, version: "1.0.0" }, null, 2)}\n`,
    );
    rmSync(join(root, STONE_FILE));
    config.set("stones", []);
    const manager = new StoneManager(config);
    await manager.save(
      Stone.fromJson({
        id: "0005-channels",
        message: "feat: split",
        patch: [PACKAGE_NAME],
        snapshot: ["@fixture/bar"],
      }),
    );
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q -m "split release channels"`.cwd(root).quiet();
    const { error, reports } = await runRollJson(config, { dryRun: true, npm: true });
    const report = reports[0] as {
      blockers: { message: string; hint?: string }[];
      status: string;
      warnings: string[];
      packages: unknown[];
      operations: { npmTag: string };
    };

    expect(error).toBeNull();
    expect(report.status).toBe("blocked");
    expect(report.operations.npmTag).toBe("latest");
    expect(report.warnings.join("\n")).toContain("Npm publication would fail: Release mixes npm dist-tags");
    expect(report.blockers[0]?.message).toBe("Release mixes npm dist-tags (latest, nightly)");
    expect(report.packages).toHaveLength(2);
  });

  test("--json emits exactly one document on stdout", async () => {
    const result = await runCli(root, ["roll", "--dry-run", "--json", "--tags"]);

    expect(result.exitCode).toBe(0);
    expect(result.stdout.trim().startsWith("{")).toBe(true);
    expect(result.stdout.trim().endsWith("}")).toBe(true);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({
      command: "roll",
      mode: "dry-run",
      published: false,
      publishedPackages: [],
      releaseId: null,
      schemaVersion: 1,
      status: "planned",
      stones: [STONE_ID],
      tags: [RELEASE_TAG],
      warnings: [],
    });
    expect(report.packages).toEqual([
      {
        integrity: null,
        name: PACKAGE_NAME,
        newVersion: "1.0.1",
        oldVersion: "1.0.0",
        private: true,
        published: false,
        registry: null,
        tag: null,
        visible: null,
      },
    ]);
    expect(readFileSync(join(root, PACKAGE_FILE), "utf-8")).toContain('"version": "1.0.0"');
  });

  test("--json reports a failure on stdout and exits non-zero", async () => {
    rmSync(join(root, STONE_FILE));

    const result = await runCli(root, ["roll", "--json", "--yes"]);

    expect(result.exitCode).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ published: false, status: "failed" });
    expect(report.error.message).toBe("No pending stones found");
    expect(result.stderr).toContain("No pending stones found");
  });

  test("--json keeps the failed release report when the config is wrongly typed", async () => {
    const configPath = join(root, ".sisyphus/config.json");
    const broken = JSON.parse(readFileSync(configPath, "utf-8"));
    broken.release.tags = "yes";
    writeFileSync(configPath, `${JSON.stringify(broken, null, 2)}\n`);

    const result = await runCli(root, ["roll", "--json", "--yes"]);

    expect(result.exitCode).toBe(1);
    const report = JSON.parse(result.stdout);
    expect(report).toMatchObject({ command: "roll", published: false, status: "failed", tags: [] });
    expect(report.error.message).toContain("release.tags must be a boolean");
  });

  test("--json is accepted alongside every mode flag", async () => {
    const outcomes = [];
    for (const args of [{ abort: true }, { resume: true }, { publishOnly: true }]) {
      outcomes.push(await runRollJson(config, args));
    }

    expect(outcomes.every((outcome) => outcome.error !== null)).toBe(true);
    expect(outcomes.map((outcome) => outcome.reports.map((report) => report.mode))).toEqual([
      ["abort"],
      ["resume"],
      ["publish-only"],
    ]);
    expect(outcomes.every((outcome) => outcome.reports[0]?.status === "failed")).toBe(true);
  });
});
