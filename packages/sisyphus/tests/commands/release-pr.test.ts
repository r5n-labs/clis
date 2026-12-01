import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createReleasePrCommand } from "../../src/commands/actions/release-pr";
import type { GitProvider } from "../../src/providers";
import { getReleaseMetadataPaths, hashReleaseSource } from "../../src/services/ReleaseSource";
import { StoneManager } from "../../src/services/StoneManager";
import { runCommand } from "../helpers/context";
import { findPromptingCalls, routeThroughRecordingSsh } from "../helpers/recording-ssh";
import {
  type Fixture,
  gitText,
  makeConfig,
  PACKAGE_FILE,
  PACKAGE_NAME,
  STONE_FILE,
  setupReleaseFixture,
} from "../helpers/release-orchestrator";

const RELEASE_BRANCH = "sisyphus/release";

describe("release PR checkout state", () => {
  const originalCwd = process.cwd();
  let fixture: Fixture;
  let providerCalls: string[];
  let createdPrs: { body: string; title: string }[];

  beforeEach(async () => {
    fixture = await setupReleaseFixture(false);
    providerCalls = [];
    createdPrs = [];
    process.chdir(fixture.root);
    await Bun.$`git checkout -qb feature`.quiet();
  });

  afterEach(() => {
    process.chdir(originalCwd);
    rmSync(fixture.root, { force: true, recursive: true });
    rmSync(fixture.remote, { force: true, recursive: true });
  });

  function fakeProvider(): GitProvider {
    const provider: Pick<GitProvider, "createPr" | "ensureLabelExists" | "findPr" | "getDefaultBranch" | "updatePr"> = {
      createPr: async ({ body, title }) => {
        providerCalls.push("create");
        createdPrs.push({ body, title });
        return {
          author: "sisyphus",
          baseBranch: "main",
          body: "",
          headBranch: RELEASE_BRANCH,
          labels: [],
          mergeCommitSha: null,
          merged: false,
          number: 42,
          title: "release",
          url: "https://example.invalid/pull/42",
        };
      },
      ensureLabelExists: async () => {
        providerCalls.push("label");
      },
      findPr: async () => {
        providerCalls.push("find");
        return null;
      },
      getDefaultBranch: async () => "main",
      updatePr: async () => {
        providerCalls.push("update");
      },
    };
    return provider as GitProvider;
  }

  async function releasePr(dryRun = true): Promise<unknown[]> {
    return runCommand(
      createReleasePrCommand(async () => fakeProvider()),
      { args: { dryRun }, config: makeConfig(fixture.root), positionals: {} },
    );
  }

  async function pushFixture() {
    await Bun.$`git add -A`.quiet();
    await Bun.$`git commit -qm "configure fixture"`.quiet();
    await Bun.$`git push origin HEAD:main`.quiet();
  }

  test("loads the provider with the configured provider settings", async () => {
    const config = makeConfig(fixture.root);
    config.set("provider", { host: "git.example.test", type: "gitlab" });
    await pushFixture();
    const received: unknown[] = [];

    await runCommand(
      createReleasePrCommand(async (settings) => {
        received.push(settings);
        return fakeProvider();
      }),
      { args: { dryRun: true }, config, positionals: {} },
    );

    expect(received).toEqual([{ host: "git.example.test", type: "gitlab" }]);
  });

  test("keeps uncommitted work on its branch without silently stashing it", async () => {
    writeFileSync(join(fixture.root, "unrelated.txt"), "uncommitted edits\n");
    writeFileSync(join(fixture.root, "untracked.txt"), "untracked work\n");
    await Bun.$`git add unrelated.txt`.quiet();
    const originalStatus = await gitText(fixture.root, ["status", "--porcelain"]);

    await expect(releasePr()).rejects.toThrow("Working tree must be clean before preparing a release PR");

    expect(await gitText(fixture.root, ["branch", "--show-current"])).toBe("feature");
    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe(originalStatus);
    expect(await gitText(fixture.root, ["stash", "list"])).toBe("");
    expect(readFileSync(join(fixture.root, "untracked.txt"), "utf8")).toBe("untracked work\n");
  });

  test.each([
    { detached: false, existing: true, fails: false },
    { detached: true, existing: true, fails: true },
    { detached: true, existing: false, fails: false },
  ])("preview preserves refs and restores checkout: %j", async ({ detached, existing, fails }) => {
    if (fails) {
      writeFileSync(
        join(fixture.root, STONE_FILE),
        JSON.stringify({ id: "0001-testtest", message: "stale", patch: ["missing"] }),
      );
      await pushFixture();
    }
    if (existing) {
      await Bun.$`git checkout -qb ${RELEASE_BRANCH}`.quiet();
      await Bun.$`git commit --allow-empty -qm "local release work"`.quiet();
      await Bun.$`git checkout feature`.quiet();
    }
    if (detached) await Bun.$`git checkout --detach`.quiet();
    const head = await gitText(fixture.root, ["rev-parse", "HEAD"]);
    const refs = await gitText(fixture.root, ["show-ref", "--heads"]);
    const remoteRefs = await gitText(fixture.root, ["ls-remote", "--heads", "origin"]);
    if (fails) await expect(releasePr()).rejects.toThrow("Pending stones reference unknown packages: missing");
    else await releasePr();
    expect(await gitText(fixture.root, ["show-ref", "--heads"])).toBe(refs);
    expect(await gitText(fixture.root, ["rev-parse", "HEAD"])).toBe(head);
    expect(await gitText(fixture.root, ["branch", "--show-current"])).toBe(detached ? "" : "feature");
    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe("");
    expect(await gitText(fixture.root, ["ls-remote", "--heads", "origin"])).toBe(remoteRefs);
    expect(providerCalls).toEqual([]);
  });

  test.each([
    { filename: "CHANGELOG.md", root: false },
    { filename: "HISTORY[release].md", root: true },
  ])("prepares and pushes generated history with config %j", async ({ filename, root }) => {
    const config = makeConfig(fixture.root);
    config.set("changelog", { ...config.get("changelog"), filename, root });
    await pushFixture();
    await releasePr(false);
    const historyPath = `packages/foo/${filename}`;
    const releaseFiles = (await gitText(fixture.root, ["ls-tree", "-r", "--name-only", RELEASE_BRANCH])).split("\n");
    expect(releaseFiles).toContain(historyPath);
    expect(releaseFiles.includes(filename)).toBe(root);
    expect(await gitText(fixture.root, ["show", `${RELEASE_BRANCH}:${historyPath}`])).toContain("1.0.1");
    expect(JSON.parse(await gitText(fixture.root, ["show", `${RELEASE_BRANCH}:${PACKAGE_FILE}`])).version).toBe(
      "1.0.1",
    );
    const prepared = JSON.parse(await gitText(fixture.root, ["show", `${RELEASE_BRANCH}:.sisyphus/config.json`]));
    expect(prepared.currentRelease.packages[PACKAGE_NAME]).toEqual({ newVersion: "1.0.1", oldVersion: "1.0.0" });
    expect(prepared.currentRelease.stoneIds).toEqual(["0001-testtest"]);
    expect(releaseFiles).not.toContain(STONE_FILE);
    expect(releaseFiles).toContain(`.sisyphus/released/${prepared.currentRelease.timestamp}/0001-testtest.json`);
    expect(await gitText(fixture.root, ["rev-parse", `origin/${RELEASE_BRANCH}`])).toBe(
      await gitText(fixture.root, ["rev-parse", RELEASE_BRANCH]),
    );
    expect(providerCalls).toEqual(["find", "label", "create"]);
    expect(await gitText(fixture.root, ["branch", "--show-current"])).toBe("feature");
    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe("");
  });

  test("commits the release under the pull request title and describes the plan and changes in the body", async () => {
    await releasePr(false);

    const [pr] = createdPrs;
    expect(pr?.title).toBe(`chore(release): ${PACKAGE_NAME}@1.0.1`);
    expect(await gitText(fixture.root, ["log", "-1", "--format=%s", RELEASE_BRANCH])).toBe(pr?.title ?? "");
    expect(await gitText(fixture.root, ["log", "-1", "--format=%b", RELEASE_BRANCH])).toBe(
      `- ${PACKAGE_NAME}@1.0.1\n\nOther changes\n- pending [foo]`,
    );
    expect(pr?.body).toContain("## Release plan");
    expect(pr?.body).toContain(`| \`${PACKAGE_NAME}\` (private) | 1.0.0 → 1.0.1 | patch | 1 change |`);
    expect(pr?.body).toContain("## Other changes\n\n- pending [foo]");
    expect(pr?.body).toContain("Stones (1)");
  });

  test("fetches and pushes without prompting when the run cannot ask for credentials", async () => {
    const ssh = await routeThroughRecordingSsh(fixture.root, fixture.remote);

    await releasePr(false);

    expect(ssh.calls()).toContainEqual(expect.stringContaining("git-upload-pack"));
    expect(ssh.calls()).toContainEqual(expect.stringContaining("git-receive-pack"));
    expect(findPromptingCalls(ssh.calls())).toEqual([]);
    expect(await gitText(fixture.root, ["--git-dir", fixture.remote, "rev-parse", RELEASE_BRANCH])).toBe(
      await gitText(fixture.root, ["rev-parse", RELEASE_BRANCH]),
    );
  });

  test("builds the release from the base branch config and records the cut commit as the baseline", async () => {
    const config = makeConfig(fixture.root);
    config.set("changelog", { ...config.get("changelog"), filename: "HISTORY.md" });
    await pushFixture();
    const cut = await gitText(fixture.root, ["rev-parse", "origin/main"]);
    config.set("changelog", { ...config.get("changelog"), filename: "CHANGES.md" });
    await Bun.$`git commit -qam "rename history on the feature branch"`.quiet();

    await releasePr(false);

    const releaseFiles = (await gitText(fixture.root, ["ls-tree", "-r", "--name-only", RELEASE_BRANCH])).split("\n");
    expect(releaseFiles).toContain("packages/foo/HISTORY.md");
    expect(releaseFiles).not.toContain("packages/foo/CHANGES.md");
    const prepared = JSON.parse(await gitText(fixture.root, ["show", `${RELEASE_BRANCH}:.sisyphus/config.json`]));
    expect(prepared.changelog.filename).toBe("HISTORY.md");
    expect(prepared.lastStone.commit).toBe(cut);
    expect(JSON.parse(readFileSync(join(fixture.root, ".sisyphus/config.json"), "utf8")).changelog.filename).toBe(
      "CHANGES.md",
    );
  });

  test("commits the config and stone moves when sisyphusDir and stonesPath are relocated", async () => {
    const config = makeConfig(fixture.root);
    config.set("sisyphusDir", "release-meta");
    config.set("stonesPath", "release/stones");
    mkdirSync(join(fixture.root, "release/stones"), { recursive: true });
    renameSync(join(fixture.root, STONE_FILE), join(fixture.root, "release/stones/0001-testtest.json"));
    await pushFixture();

    await releasePr(false);

    const releaseFiles = (await gitText(fixture.root, ["ls-tree", "-r", "--name-only", RELEASE_BRANCH])).split("\n");
    const prepared = JSON.parse(await gitText(fixture.root, ["show", `${RELEASE_BRANCH}:.sisyphus/config.json`]));
    expect(prepared.currentRelease.stoneIds).toEqual(["0001-testtest"]);
    expect(releaseFiles).not.toContain("release/stones/0001-testtest.json");
    expect(releaseFiles).toContain(`release-meta/released/${prepared.currentRelease.timestamp}/0001-testtest.json`);
    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe("");

    await Bun.$`git checkout -q ${RELEASE_BRANCH}`.quiet();
    expect(await hashReleaseSource(...getReleaseMetadataPaths(makeConfig(fixture.root)))).toBe(
      prepared.currentRelease.sourceHash,
    );
  });

  test("staging failure prevents a release commit, push, and provider progression", async () => {
    writeFileSync(join(fixture.root, ".gitignore"), "CHANGELOG.md\n");
    await pushFixture();
    const base = await gitText(fixture.root, ["rev-parse", "HEAD"]);
    const remoteRefs = await gitText(fixture.root, ["ls-remote", "--heads", "origin"]);
    const stonesBefore = readdirSync(join(fixture.root, ".sisyphus/stones"));
    const failure = await releasePr(false).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain("ignored by one of your .gitignore files");
    expect(await gitText(fixture.root, ["rev-parse", RELEASE_BRANCH])).toBe(base);
    expect(await gitText(fixture.root, ["ls-remote", "--heads", "origin"])).toBe(remoteRefs);
    expect(providerCalls).toEqual([]);
    expect(await gitText(fixture.root, ["branch", "--show-current"])).toBe("feature");
    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe("");
    expect(readdirSync(join(fixture.root, ".sisyphus/stones"))).toEqual(stonesBefore);
  });

  test("failed preparation removes the files it created and keeps files ignored only on the user's branch", async () => {
    writeFileSync(join(fixture.root, ".gitignore"), "CHANGELOG.md\n");
    await pushFixture();
    writeFileSync(join(fixture.root, ".gitignore"), "CHANGELOG.md\nlocal-data/\n");
    await Bun.$`git commit -qam "ignore local data on the feature branch"`.quiet();
    mkdirSync(join(fixture.root, "local-data"));
    writeFileSync(join(fixture.root, "local-data/notes.txt"), "irreplaceable\n");
    const stonesBefore = readdirSync(join(fixture.root, ".sisyphus/stones"));

    await expect(releasePr(false)).rejects.toThrow("ignored by one of your .gitignore files");

    expect(await gitText(fixture.root, ["branch", "--show-current"])).toBe("feature");
    expect(readFileSync(join(fixture.root, "local-data/notes.txt"), "utf8")).toBe("irreplaceable\n");
    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe("");
    expect(readdirSync(join(fixture.root, ".sisyphus/stones"))).toEqual(stonesBefore);
    expect(existsSync(join(fixture.root, ".sisyphus/released"))).toBe(false);
  });

  test("the GitHub stone commit pushes only the new stone to the base branch from a detached checkout", async () => {
    const templatePath = join(import.meta.dir, "../../src/commands/actions/templates/github/sis-create-stone.yml");
    const workflow = Bun.YAML.parse(await Bun.file(templatePath).text()) as {
      jobs: { "handle-merge": { steps: { name?: string; run?: string }[] } };
    };
    const commitStep = workflow.jobs["handle-merge"].steps.find((step) => step.name === "Commit and push stone");
    if (!commitStep?.run) throw new Error("Expected a stone commit step");
    const manager = new StoneManager(makeConfig(fixture.root));
    const stone = await manager.create({ message: "release fixture", patch: ["@fixture/foo"] });
    await Bun.$`git push -u origin feature`.quiet();

    await Bun.$`git checkout -q --detach`.quiet();

    await Bun.$`bash -e -c ${commitStep.run}`.env({ ...process.env, BASE_REF: "feature", PR_NUMBER: "42" }).quiet();

    expect(await gitText(fixture.root, ["status", "--porcelain"])).toBe("");
    expect(await gitText(fixture.root, ["rev-parse", "origin/feature"])).toBe(
      await gitText(fixture.root, ["rev-parse", "HEAD"]),
    );
    expect(await gitText(fixture.root, ["log", "-1", "--format=%s", "origin/feature"])).toBe(
      "chore: add stone from PR #42",
    );
    expect(await gitText(fixture.root, ["diff", "--name-status", "HEAD^", "HEAD"])).toBe(
      `A\t.sisyphus/stones/${stone.id}.json`,
    );
    expect(JSON.parse(await gitText(fixture.root, ["show", `HEAD:.sisyphus/stones/${stone.id}.json`])).id).toBe(
      stone.id,
    );
    expect(await gitText(fixture.root, ["show", "HEAD:.sisyphus/config.json"])).not.toContain(stone.id);
  });
});
