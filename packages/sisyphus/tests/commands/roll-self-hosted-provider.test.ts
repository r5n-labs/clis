import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ConfigManager } from "@r5n/cli-core";
import { git } from "@r5n/cli-core/testing";
import { ReleaseLedger } from "../../src/services/release-ledger";
import type { SisyphusConfig } from "../../src/types";
import { type RecordingSsh, routeThroughRecordingSsh } from "../helpers/recording-ssh";
import {
  type Fixture,
  makeConfig,
  PACKAGE_NAME,
  RELEASE_TAG,
  STONE_FILE,
  setupReleaseFixture,
} from "../helpers/release-orchestrator";
import { runRollJson } from "../helpers/roll";

const PUSH_ARGS = { changelog: false, createRelease: false, npm: false, push: true, tags: true };
const SELF_HOSTED_DESTINATION = {
  canonicalUrl: "ssh://git@sisyphus.test/acme/widgets.git",
  owner: "acme",
  provider: "github",
  repo: "widgets",
};

describe("roll to a self-hosted provider named in the config", () => {
  const originalCwd = process.cwd();
  let fixture: Fixture;
  let ssh: RecordingSsh;
  let baseCommit: string;

  beforeEach(async () => {
    fixture = await setupReleaseFixture(false);
    process.chdir(fixture.root);
    ssh = await routeThroughRecordingSsh(fixture.root, fixture.remote);
    makeConfig(fixture.root).set("provider", { type: "github" });
    await Bun.$`git commit -q -am "name the self-hosted provider"`.quiet();
    await Bun.$`git push -q origin main`.quiet();
    baseCommit = await git(fixture.root, "rev-parse", "HEAD");
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(fixture.root, { force: true, recursive: true });
    rmSync(fixture.remote, { force: true, recursive: true });
  });

  function config(): ConfigManager<SisyphusConfig> {
    return makeConfig(fixture.root);
  }

  async function remoteRef(ref: string): Promise<string> {
    return git(fixture.root, "--git-dir", fixture.remote, "rev-parse", ref);
  }

  async function startPushWhileUnreachable(): Promise<string> {
    ssh.setReachable(false);
    const { error, reports } = await runRollJson(config(), PUSH_ARGS);
    ssh.setReachable(true);

    expect(error).toMatchObject({ message: "Release incomplete after remote push began" });
    expect(reports[0]).toMatchObject({ status: "failed" });
    const active = await ReleaseLedger.loadActive(fixture.root);
    expect(active?.data.operations.push).toMatchObject({ destination: SELF_HOSTED_DESTINATION, state: "started" });
    return git(fixture.root, "rev-parse", "HEAD");
  }

  test("previews changelog commit links on the configured host", async () => {
    const commit = {
      hash: "abc1234",
      message: "fix: steady the boulder",
      packages: [PACKAGE_NAME],
      subject: "steady the boulder",
      type: "fix",
    };
    const stone = { commits: [commit], id: "0001-testtest", message: "pending", patch: [PACKAGE_NAME] };
    writeFileSync(join(fixture.root, STONE_FILE), `${JSON.stringify(stone)}\n`);
    await Bun.$`git commit -q -am "record the stone commit"`.quiet();

    const { error, reports } = await runRollJson(config(), { preview: true });

    expect(error).toBeNull();
    expect(JSON.stringify(reports[0])).toContain("https://sisyphus.test/acme/widgets/commit/abc1234");
  });

  test("pushes the release commit and tags", async () => {
    const { error, reports } = await runRollJson(config(), PUSH_ARGS);

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ operations: { pushed: true }, status: "completed" });
    const releaseCommit = await git(fixture.root, "rev-parse", "HEAD");
    expect(releaseCommit).not.toBe(baseCommit);
    expect(await remoteRef("refs/heads/main")).toBe(releaseCommit);
    expect(await remoteRef(`refs/tags/${RELEASE_TAG}^{}`)).toBe(releaseCommit);
  });

  test("resume finishes a push that was interrupted", async () => {
    const releaseCommit = await startPushWhileUnreachable();

    const { error, reports } = await runRollJson(config(), { resume: true });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ mode: "resume", status: "completed" });
    expect(await remoteRef("refs/heads/main")).toBe(releaseCommit);
    expect(await remoteRef(`refs/tags/${RELEASE_TAG}^{}`)).toBe(releaseCommit);
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });

  test("abort confirms that nothing reached the remote and discards the release", async () => {
    await startPushWhileUnreachable();

    const { error, reports } = await runRollJson(config(), { abort: true });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({
      abort: { commitDiscarded: true, deletedTags: [RELEASE_TAG] },
      mode: "abort",
      status: "aborted",
    });
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(baseCommit);
    expect(await remoteRef("refs/heads/main")).toBe(baseCommit);
    expect(await ReleaseLedger.loadActive(fixture.root)).toBeNull();
  });
});
