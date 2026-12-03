import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { git } from "@r5n/cli-core/testing";
import { findPromptingCalls, routeThroughRecordingSsh } from "../helpers/recording-ssh";
import { type Fixture, makeConfig, RELEASE_TAG, setupReleaseFixture } from "../helpers/release-orchestrator";
import { runRollJson } from "../helpers/roll";

describe("roll network Git without a way to prompt", () => {
  const originalCwd = process.cwd();
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setupReleaseFixture(false);
    process.chdir(fixture.root);
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(fixture.root, { force: true, recursive: true });
    rmSync(fixture.remote, { force: true, recursive: true });
  });

  test("--json pushes with prompts disabled and SSH batch mode on the configured command", async () => {
    const ssh = await routeThroughRecordingSsh(fixture.root, fixture.remote);

    const { error, reports } = await runRollJson(makeConfig(fixture.root), {
      changelog: false,
      createRelease: false,
      npm: false,
      push: true,
      tags: true,
    });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ operations: { pushed: true }, status: "completed" });
    expect(ssh.calls()).toContainEqual(expect.stringContaining("git-receive-pack"));
    expect(findPromptingCalls(ssh.calls())).toEqual([]);
    const releaseCommit = await git(fixture.root, "rev-parse", "HEAD");
    expect(await git(fixture.root, "--git-dir", fixture.remote, "rev-parse", "refs/heads/main")).toBe(releaseCommit);
    expect(await git(fixture.root, "--git-dir", fixture.remote, "rev-parse", `refs/tags/${RELEASE_TAG}^{}`)).toBe(
      releaseCommit,
    );
  });
});
