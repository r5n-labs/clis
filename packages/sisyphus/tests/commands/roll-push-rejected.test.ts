import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ReleaseOrchestrator } from "../../src/services/ReleaseOrchestrator";
import { ReleaseLedger } from "../../src/services/release-ledger";
import {
  type Fixture,
  gitText,
  makeConfig,
  PACKAGE_FILE,
  RELEASE_TAG,
  STONE_FILE,
  setupReleaseFixture,
} from "../helpers/release-orchestrator";
import { runRoll, runRollJson } from "../helpers/roll";

const EXECUTABLE_MODE = 0o755;
const PUSH_ARGS = { changelog: false, createRelease: false, npm: false, push: true, tags: true };

function rejectRemoteTags(remote: string): string {
  const hookPath = join(remote, "hooks/update");
  writeFileSync(hookPath, '#!/bin/sh\ncase "$1" in\n  refs/tags/*) exit 1 ;;\nesac\nexit 0\n');
  chmodSync(hookPath, EXECUTABLE_MODE);
  return hookPath;
}

describe("roll after the remote rejects the release push", () => {
  const originalCwd = process.cwd();
  let fixture: Fixture;
  let baseCommit: string;

  beforeEach(async () => {
    fixture = await setupReleaseFixture(false);
    process.chdir(fixture.root);
    baseCommit = await gitText(fixture.root, ["rev-parse", "HEAD"]);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(fixture.root, { force: true, recursive: true });
    rmSync(fixture.remote, { force: true, recursive: true });
  });

  test("leaves a release that names both recovery paths", async () => {
    rejectRemoteTags(fixture.remote);

    const { error, reports } = await runRollJson(makeConfig(fixture.root), PUSH_ARGS);

    expect(error).toMatchObject({ _tag: "ReleasePushNotApplied" });
    expect(reports[0]).toMatchObject({
      error: {
        hint: expect.stringContaining("sis roll --abort"),
        message: "Remote origin rejected the release push; no release ref reached origin",
      },
      operations: { pushed: false },
      status: "failed",
    });
    expect((await gitText(fixture.root, ["ls-remote", fixture.remote, "refs/heads/main"])).split("\t")[0]).toBe(
      baseCommit,
    );
    const active = await ReleaseLedger.loadActive(fixture.root);
    expect(active?.data.operations.push?.state).toBe("pending");
  });

  test("abort discards the release commit and tags and restores the release files", async () => {
    rejectRemoteTags(fixture.remote);
    const originalPackage = readFileSync(join(fixture.root, PACKAGE_FILE), "utf-8");
    const originalStone = readFileSync(join(fixture.root, STONE_FILE), "utf-8");
    await expect(runRoll(makeConfig(fixture.root), PUSH_ARGS)).rejects.toThrow("no release ref reached origin");
    const releaseCommit = await gitText(fixture.root, ["rev-parse", "HEAD"]);
    expect(releaseCommit).not.toBe(baseCommit);

    const { error, reports } = await runRollJson(makeConfig(fixture.root), { abort: true });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({
      abort: { commitDiscarded: true, deletedTags: [RELEASE_TAG] },
      mode: "abort",
      releaseCommit: null,
      status: "aborted",
      tags: [],
    });
    expect(await gitText(fixture.root, ["rev-parse", "HEAD"])).toBe(baseCommit);
    expect(await gitText(fixture.root, ["tag", "--list", RELEASE_TAG])).toBe("");
    expect(readFileSync(join(fixture.root, PACKAGE_FILE), "utf-8")).toBe(originalPackage);
    expect(readFileSync(join(fixture.root, STONE_FILE), "utf-8")).toBe(originalStone);
    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe("");
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });

  test("abort keeps a release commit that HEAD has moved past", async () => {
    rejectRemoteTags(fixture.remote);
    await expect(runRoll(makeConfig(fixture.root), PUSH_ARGS)).rejects.toThrow("no release ref reached origin");
    const releaseCommit = await gitText(fixture.root, ["rev-parse", "HEAD"]);
    await Bun.$`git commit -q --allow-empty -m "later work"`.quiet();

    const outcome = await ReleaseOrchestrator.abort();

    expect(outcome.commitDiscarded).toBe(false);
    expect(outcome.deletedTags).toEqual([RELEASE_TAG]);
    expect(outcome.warnings).toEqual([expect.stringContaining(`Kept release commit ${releaseCommit}`)]);
    expect(await gitText(fixture.root, ["rev-parse", "HEAD~1"])).toBe(releaseCommit);
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });

  test("resume retries the push once the remote accepts it", async () => {
    const hookPath = rejectRemoteTags(fixture.remote);
    await expect(runRoll(makeConfig(fixture.root), PUSH_ARGS)).rejects.toThrow("no release ref reached origin");
    const releaseCommit = await gitText(fixture.root, ["rev-parse", "HEAD"]);

    await expect(ReleaseOrchestrator.resume(makeConfig(fixture.root))).rejects.toThrow("no release ref reached origin");
    rmSync(hookPath);
    await ReleaseOrchestrator.resume(makeConfig(fixture.root));

    expect(await gitText(fixture.root, ["ls-remote", fixture.remote, "refs/heads/main"])).toContain(releaseCommit);
    expect(await gitText(fixture.root, ["ls-remote", fixture.remote, `refs/tags/${RELEASE_TAG}`])).toContain(
      releaseCommit,
    );
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
    expect(existsSync(join(fixture.root, STONE_FILE))).toBe(false);
  });
});
