import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "@r5n/cli-core/testing";
import { resolveReleaseRunLockPath } from "../../src/services/release/run-lock";
import { ReleaseLedger } from "../../src/services/release-ledger";
import { runSis } from "../helpers/cli";
import {
  type Fixture,
  makeConfig,
  PACKAGE_FILE,
  RELEASE_TAG,
  releaseFixtureFactory,
  STONE_FILE,
} from "../helpers/release-orchestrator";
import { createGitInterloper, holdReleaseRunLock, type RunLockHolder } from "../helpers/release-race";
import { runRoll, runRollJson } from "../helpers/roll";

const EXECUTABLE_MODE = 0o755;
const PUSH_ARGS = { changelog: false, createRelease: false, npm: false, push: true, tags: true };
const PUSH_FLAGS = ["--push", "--tags", "--no-changelog", "--no-npm", "--no-create-release", "--yes", "--json"];
const LEDGER_CHANGED = "another process changed its recovery ledger";
const TAKEN_OVER_CONFIG = `${JSON.stringify({ lastStone: { commit: "interloper", date: "2026-01-01T00:00:00.000Z" } })}\n`;

function rejectRemoteTags(remote: string): string {
  const hookPath = join(remote, "hooks/update");
  writeFileSync(hookPath, '#!/bin/sh\ncase "$1" in\n  refs/tags/*) exit 1 ;;\nesac\nexit 0\n');
  chmodSync(hookPath, EXECUTABLE_MODE);
  return hookPath;
}

async function remoteRef(fixture: Fixture, ref: string): Promise<string> {
  return (await git(fixture.root, "ls-remote", fixture.remote, ref)).split("\t")[0] ?? "";
}

describe("release run lock", () => {
  const setupFixture = releaseFixtureFactory();
  const holders: RunLockHolder[] = [];
  let fixture: Fixture;
  let baseCommit: string;

  beforeEach(async () => {
    fixture = await setupFixture(false);
    baseCommit = await git(fixture.root, "rev-parse", "HEAD");
  });

  afterEach(async () => {
    for (const holder of holders.splice(0)) await holder.kill();
  });

  async function leaveUnpushedRelease(): Promise<{ ledgerText: string; releaseCommit: string }> {
    const hookPath = rejectRemoteTags(fixture.remote);
    await expect(runRoll(makeConfig(fixture.root), PUSH_ARGS)).rejects.toThrow("no release ref reached origin");
    rmSync(hookPath);
    const active = await ReleaseLedger.loadActive(fixture.root);
    if (!active) throw new Error("Expected an active release ledger");
    return {
      ledgerText: readFileSync(active.activePath, "utf-8"),
      releaseCommit: await git(fixture.root, "rev-parse", "HEAD"),
    };
  }

  async function hold(): Promise<RunLockHolder> {
    const holder = await holdReleaseRunLock(fixture.root);
    holders.push(holder);
    return holder;
  }

  test("refuses abort, resume, a publish-only release and a new roll while another process holds it, and changes nothing", async () => {
    const { ledgerText, releaseCommit } = await leaveUnpushedRelease();
    const holder = await hold();

    for (const args of [{ abort: true }, { resume: true }, { publishOnly: true }, PUSH_ARGS]) {
      const { error } = await runRollJson(makeConfig(fixture.root), args);
      expect(error).toMatchObject({
        _tag: "ReleaseInProgress",
        message: "Another release is running in this repository",
      });
    }

    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(releaseCommit);
    expect(await git(fixture.root, "tag", "--list", RELEASE_TAG)).toBe(RELEASE_TAG);
    expect(await remoteRef(fixture, "refs/heads/main")).toBe(baseCommit);
    const active = await ReleaseLedger.loadActive(fixture.root);
    expect(active && readFileSync(active.activePath, "utf-8")).toBe(ledgerText);

    await holder.release();
    const { error, reports } = await runRollJson(makeConfig(fixture.root), { abort: true });
    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({
      abort: { commitDiscarded: true, deletedTags: [RELEASE_TAG] },
      status: "aborted",
    });
    expect(existsSync(await resolveReleaseRunLockPath(fixture.root))).toBe(false);
  });

  test("recovers the lock of a release process that died", async () => {
    await leaveUnpushedRelease();
    const holder = await hold();
    await holder.kill();
    const lockPath = await resolveReleaseRunLockPath(fixture.root);
    expect(existsSync(lockPath)).toBe(true);

    const { error } = await runRollJson(makeConfig(fixture.root), { abort: true });

    expect(error).toBeNull();
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(baseCommit);
    expect(existsSync(lockPath)).toBe(false);
  });

  test("lets a dry run inspect the release while another process holds it", async () => {
    await hold();

    const { error, reports } = await runRollJson(makeConfig(fixture.root), { ...PUSH_ARGS, dryRun: true });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ mode: "dry-run", status: "planned" });
  });
});

describe("release recovery against a process that ignores the run lock", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;
  let baseCommit: string;

  beforeEach(async () => {
    fixture = await setupFixture(false);
    baseCommit = await git(fixture.root, "rev-parse", "HEAD");
  });

  test("abort keeps the release commit and tags when another process pushed after abort loaded the ledger", async () => {
    const hookPath = rejectRemoteTags(fixture.remote);
    await expect(runRoll(makeConfig(fixture.root), PUSH_ARGS)).rejects.toThrow("no release ref reached origin");
    rmSync(hookPath);
    const releaseCommit = await git(fixture.root, "rev-parse", "HEAD");
    const interloper = await createGitInterloper(
      fixture.root,
      { fireOn: "rev-parse HEAD" },
      { kind: "push", remote: fixture.remote },
    );

    const result = await runSis(["roll", "--abort", "--json"], { cwd: fixture.root, env: interloper.env });

    expect(interloper.fired()).toBe(true);
    expect(result.exitCode).toBe(1);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(releaseCommit);
    expect(await git(fixture.root, "tag", "--list", RELEASE_TAG)).toBe(RELEASE_TAG);
    expect(await remoteRef(fixture, "refs/heads/main")).toBe(releaseCommit);
    const active = await ReleaseLedger.loadActive(fixture.root);
    expect(active?.data.operations.push?.state).toBe("started");
    expect(JSON.parse(result.stdout)).toMatchObject({ error: { message: expect.stringContaining(LEDGER_CHANGED) } });
  });

  test("a failing roll keeps its release commit and tags when another process pushed them", async () => {
    const interloper = await createGitInterloper(
      fixture.root,
      { armOn: `rev-parse refs/tags/${RELEASE_TAG}`, failFired: true, fireOn: "remote get-url --push --all origin" },
      { kind: "push", remote: fixture.remote },
    );

    const result = await runSis(["roll", ...PUSH_FLAGS], { cwd: fixture.root, env: interloper.env });

    expect(interloper.fired()).toBe(true);
    expect(result.exitCode).toBe(1);
    const releaseCommit = await remoteRef(fixture, "refs/heads/main");
    expect(releaseCommit).not.toBe(baseCommit);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(releaseCommit);
    expect(await git(fixture.root, "tag", "--list", RELEASE_TAG)).toBe(RELEASE_TAG);
    const active = await ReleaseLedger.loadActive(fixture.root);
    expect(active?.data.operations.push?.state).toBe("started");
  });

  test("a roll whose ledger creation loses to another process leaves that process's stones and config alone", async () => {
    const config = join(fixture.root, ".sisyphus/config.json");
    const stone = join(fixture.root, STONE_FILE);
    const originalPackage = readFileSync(join(fixture.root, PACKAGE_FILE), "utf-8");
    const interloper = await createGitInterloper(
      fixture.root,
      { armOn: "remote get-url --push --all origin", fireOn: "rev-parse HEAD" },
      { config, configText: TAKEN_OVER_CONFIG, kind: "take-over", stone },
    );

    const result = await runSis(["roll", ...PUSH_FLAGS], { cwd: fixture.root, env: interloper.env });

    expect(interloper.fired()).toBe(true);
    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toMatchObject({
      error: { message: expect.stringContaining("active ledger already exists") },
    });
    expect(existsSync(stone)).toBe(false);
    expect(readFileSync(config, "utf-8")).toBe(TAKEN_OVER_CONFIG);
    expect(readFileSync(join(fixture.root, PACKAGE_FILE), "utf-8")).toBe(originalPackage);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(baseCommit);
    expect(existsSync(await resolveReleaseRunLockPath(fixture.root))).toBe(false);
  });
});
