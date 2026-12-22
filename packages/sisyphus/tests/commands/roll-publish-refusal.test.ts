import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, isolatedGitEnv } from "@r5n/cli-core/testing";
import { getReleaseMetadataPaths, hashReleasePlan, hashReleaseSource } from "../../src/services/ReleaseSource";
import { StoneManager } from "../../src/services/StoneManager";
import { runSis } from "../helpers/cli";
import { type CommandShim, createCommandShim } from "../helpers/command-shim";
import { makeConfig, PACKAGE_FILE, PACKAGE_NAME, releaseFixtureFactory } from "../helpers/release-orchestrator";
import { landCommit, prepareSoundRelease, prepareStaleRelease, recordingProvider } from "../helpers/stale-release";

const PUBLISH_ONLY_CHECK = ["roll", "--publish-only", "--dry-run", "--tags", "--no-npm", "--json"];
const RECREATE_HINT = "Recreate the release PR before publishing";
const SOURCE_CHANGED_HINT =
  "The base branch moved after the release PR was cut, so this release can never be published; the next `sis roll --pr` on the base branch carries its stones into a new release PR";
const EDITED_PLAN_HASH = "f".repeat(64);
const EDITED_VERSION = "1.0.9";

type PublishOnlyCheck = { exitCode: number; report: Record<string, unknown>; stderr: string };

type Refusal = {
  hint: string;
  message: string;
  name: string;
  refuse: (root: string, timestamp: string) => Promise<void>;
  tag: string;
};

async function recordMatchingHashes(root: string): Promise<void> {
  const config = makeConfig(root);
  const current = config.get("currentRelease");
  if (!current) throw new Error("Expected currentRelease");
  const stones = await new StoneManager(config).getReleasedStones(current.timestamp, current.stoneIds);
  const plan = {
    packages: current.packages,
    sourceHash: await hashReleaseSource(...getReleaseMetadataPaths(config)),
    stoneIds: current.stoneIds,
    timestamp: current.timestamp,
  };
  config.set("currentRelease", {
    ...plan,
    planHash: hashReleasePlan(
      plan,
      stones.map((stone) => stone.toJson()),
    ),
  });
}

const REFUSALS: Refusal[] = [
  {
    hint: "Check out the exact release commit before publishing",
    message: `Package ${PACKAGE_NAME} is at ${EDITED_VERSION}, but currentRelease expects 1.0.1`,
    name: "a package at another version",
    refuse: async (root) => {
      writeFileSync(
        join(root, PACKAGE_FILE),
        `${JSON.stringify({ name: PACKAGE_NAME, private: true, version: EDITED_VERSION }, null, 2)}\n`,
      );
      await recordMatchingHashes(root);
      await landCommit(root, {}, "chore: move foo to another version");
    },
    tag: "ReleaseVersionMismatch",
  },
  {
    hint: RECREATE_HINT,
    message: "No archived stones found for currentRelease",
    name: "a removed archive file",
    refuse: async (root, timestamp) => {
      await Bun.$`git rm -q ${`.sisyphus/released/${timestamp}/0001-testtest.json`}`.cwd(root).quiet();
      await landCommit(root, {}, "chore: remove the archived stone");
    },
    tag: "ReleasePlanChanged",
  },
  {
    hint: RECREATE_HINT,
    message: "Prepared release plan has changed",
    name: "an edited planHash",
    refuse: async (root) => {
      const config = makeConfig(root);
      const current = config.get("currentRelease");
      if (!current) throw new Error("Expected currentRelease");
      config.set("currentRelease", { ...current, planHash: EDITED_PLAN_HASH });
      await landCommit(root, {}, "chore: edit the plan hash");
    },
    tag: "ReleasePlanChanged",
  },
  {
    hint: "Run `sis roll --pr` first to prepare a release",
    message: "No currentRelease found in config",
    name: "no currentRelease",
    refuse: async (root) => {
      makeConfig(root).delete("currentRelease");
      await landCommit(root, {}, "chore: drop the release");
    },
    tag: "ReleaseNotPrepared",
  },
];

describe("publish-only refusals", () => {
  const setupFixture = releaseFixtureFactory();
  let shimRoot: string;
  let npm: CommandShim;

  beforeEach(() => {
    shimRoot = mkdtempSync(join(tmpdir(), "sisyphus-npm-shim-"));
    npm = createCommandShim(shimRoot, ["npm"]);
    npm.rules([{ contains: ["npm"], exitCode: 1, stderr: "npm must not run in a publish-only check\n" }]);
  });

  afterEach(() => {
    rmSync(shimRoot, { force: true, recursive: true });
  });

  async function publishOnlyCheck(root: string): Promise<PublishOnlyCheck> {
    const result = await runSis(PUBLISH_ONLY_CHECK, {
      cwd: root,
      env: isolatedGitEnv({ PATH: `${npm.bin}:${process.env.PATH}` }),
    });
    return { exitCode: result.exitCode, report: JSON.parse(result.stdout), stderr: result.stderr };
  }

  async function expectNothingCreated(root: string): Promise<void> {
    expect(await git(root, "tag", "--list")).toBe("");
    expect(existsSync(join(root, await git(root, "rev-parse", "--git-path", "sisyphus/release")))).toBe(false);
    expect(npm.calls()).toEqual([]);
  }

  test("refuses a release merged after the base moved with ReleaseSourceChanged, and plans one merged at the tip", async () => {
    const stale = await setupFixture(false);
    await prepareStaleRelease(stale.root, recordingProvider());

    const refused = await publishOnlyCheck(stale.root);

    expect(refused.exitCode).toBe(1);
    expect(refused.report).toMatchObject({
      error: {
        _tag: "ReleaseSourceChanged",
        hint: SOURCE_CHANGED_HINT,
        message: "Current checkout does not match the prepared release source",
      },
      mode: "publish-only",
      status: "failed",
    });
    await expectNothingCreated(stale.root);

    const sound = await setupFixture(false);
    await prepareSoundRelease(sound.root, recordingProvider());

    const planned = await publishOnlyCheck(sound.root);

    expect(planned.exitCode, planned.stderr).toBe(0);
    expect(planned.report).toMatchObject({ mode: "publish-only", status: "planned" });
    expect(planned.report).not.toHaveProperty("error");
    expect(npm.calls()).toEqual([]);
  });

  test.each(REFUSALS)("refuses $name with $tag", async ({ hint, message, refuse, tag }) => {
    const { root } = await setupFixture(false);
    const { timestamp } = await prepareSoundRelease(root, recordingProvider());
    await refuse(root, timestamp);

    const refused = await publishOnlyCheck(root);

    expect(refused.exitCode).toBe(1);
    expect(refused.report).toMatchObject({ error: { _tag: tag, hint, message }, status: "failed" });
    await expectNothingCreated(root);
  });
});
