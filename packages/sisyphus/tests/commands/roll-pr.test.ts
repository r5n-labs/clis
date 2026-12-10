import { beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type ConfigManager, UsageError } from "@r5n/cli-core";
import { git, isolatedGitEnv } from "@r5n/cli-core/testing";
import { createRollCommand } from "../../src/commands/roll";
import type { ProviderLoader } from "../../src/commands/roll-pr";
import type { GitProvider } from "../../src/providers";
import { getReleaseMetadataPaths, hashReleaseSource } from "../../src/services/ReleaseSource";
import { StoneManager } from "../../src/services/StoneManager";
import type { SisyphusConfig } from "../../src/types";
import { runSis } from "../helpers/cli";
import { runCommand } from "../helpers/context";
import { findPromptingCalls, routeThroughRecordingSsh } from "../helpers/recording-ssh";
import {
  commitPaths,
  type Fixture,
  makeConfig,
  PACKAGE_FILE,
  PACKAGE_NAME,
  releaseFixtureFactory,
  STONE_FILE,
} from "../helpers/release-orchestrator";
import { type RollArgs, runRollJson } from "../helpers/roll";

const RELEASE_BRANCH = "sisyphus/release";
const PR_ARGS: RollArgs = { abort: false, pr: true, publishOnly: false, resume: false, yes: false };

function rollPr(
  loader: ProviderLoader,
  config: ConfigManager<SisyphusConfig>,
  args: Partial<RollArgs> = {},
): Promise<unknown[]> {
  return runCommand(createRollCommand(loader), { args: { ...PR_ARGS, ...args }, config, positionals: {} });
}

describe("release PR checkout state", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;
  let providerCalls: string[];
  let createdPrs: { body: string; title: string }[];

  beforeEach(async () => {
    fixture = await setupFixture(false);
    providerCalls = [];
    createdPrs = [];
    await Bun.$`git checkout -qb feature`.quiet();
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
    return rollPr(async () => fakeProvider(), makeConfig(fixture.root), { dryRun });
  }

  async function pushFixture() {
    await commitPaths(fixture.root, "configure fixture", "-A");
    await Bun.$`git push origin HEAD:main`.quiet();
  }

  test("loads the provider with the configured provider settings", async () => {
    const config = makeConfig(fixture.root);
    config.set("provider", { host: "git.example.test", type: "gitlab" });
    await pushFixture();
    const received: unknown[] = [];

    await rollPr(
      async (settings) => {
        received.push(settings);
        return fakeProvider();
      },
      config,
      { dryRun: true },
    );

    expect(received).toEqual([{ host: "git.example.test", type: "gitlab" }]);
  });

  test("keeps uncommitted work on its branch without silently stashing it", async () => {
    writeFileSync(join(fixture.root, "unrelated.txt"), "uncommitted edits\n");
    writeFileSync(join(fixture.root, "untracked.txt"), "untracked work\n");
    await Bun.$`git add unrelated.txt`.quiet();
    const originalStatus = await git(fixture.root, "status", "--porcelain");

    await expect(releasePr()).rejects.toThrow("Working tree must be clean before preparing a release PR");

    expect(await git(fixture.root, "branch", "--show-current")).toBe("feature");
    expect(await git(fixture.root, "status", "--porcelain")).toBe(originalStatus);
    expect(await git(fixture.root, "stash", "list")).toBe("");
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
    const head = await git(fixture.root, "rev-parse", "HEAD");
    const refs = await git(fixture.root, "show-ref", "--heads");
    const remoteRefs = await git(fixture.root, "ls-remote", "--heads", "origin");
    if (fails) await expect(releasePr()).rejects.toThrow("Pending stones reference unknown packages: missing");
    else await releasePr();
    expect(await git(fixture.root, "show-ref", "--heads")).toBe(refs);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(head);
    expect(await git(fixture.root, "branch", "--show-current")).toBe(detached ? "" : "feature");
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
    expect(await git(fixture.root, "ls-remote", "--heads", "origin")).toBe(remoteRefs);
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
    const releaseFiles = (await git(fixture.root, "ls-tree", "-r", "--name-only", RELEASE_BRANCH)).split("\n");
    expect(releaseFiles).toContain(historyPath);
    expect(releaseFiles.includes(filename)).toBe(root);
    expect(await git(fixture.root, "show", `${RELEASE_BRANCH}:${historyPath}`)).toContain("1.0.1");
    expect(JSON.parse(await git(fixture.root, "show", `${RELEASE_BRANCH}:${PACKAGE_FILE}`)).version).toBe("1.0.1");
    const prepared = JSON.parse(await git(fixture.root, "show", `${RELEASE_BRANCH}:.sisyphus/config.json`));
    expect(prepared.currentRelease.packages[PACKAGE_NAME]).toEqual({ newVersion: "1.0.1", oldVersion: "1.0.0" });
    expect(prepared.currentRelease.stoneIds).toEqual(["0001-testtest"]);
    expect(releaseFiles).not.toContain(STONE_FILE);
    expect(releaseFiles).toContain(`.sisyphus/released/${prepared.currentRelease.timestamp}/0001-testtest.json`);
    expect(await git(fixture.root, "rev-parse", `origin/${RELEASE_BRANCH}`)).toBe(
      await git(fixture.root, "rev-parse", RELEASE_BRANCH),
    );
    expect(providerCalls).toEqual(["find", "label", "create"]);
    expect(await git(fixture.root, "branch", "--show-current")).toBe("feature");
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
  });

  test("prints the release PR document, never the release report", async () => {
    const [document] = await releasePr(false);

    expect(document).toEqual({
      packages: [{ name: PACKAGE_NAME, newVersion: "1.0.1", version: "1.0.0" }],
      pr: { number: 42, url: "https://example.invalid/pull/42" },
      status: "created",
      stones: ["0001-testtest"],
      title: `chore(release): ${PACKAGE_NAME}@1.0.1`,
    });
  });

  test("records currentRelease with the 0.15 keys so publish-only plans the pushed release", async () => {
    await releasePr(false);
    await Bun.$`git checkout -q ${RELEASE_BRANCH}`.quiet();

    const prepared = JSON.parse(readFileSync(join(fixture.root, ".sisyphus/config.json"), "utf8"));
    expect(Object.keys(prepared.currentRelease).sort()).toEqual([
      "packages",
      "planHash",
      "sourceHash",
      "stoneIds",
      "timestamp",
    ]);

    const { error, reports } = await runRollJson(makeConfig(fixture.root), {
      dryRun: true,
      npm: false,
      publishOnly: true,
      tags: true,
    });

    expect(error).toBeNull();
    expect(reports[0]).toMatchObject({ mode: "publish-only", status: "planned" });
  });

  test("commits the release under the pull request title and describes the plan and changes in the body", async () => {
    await releasePr(false);

    const [pr] = createdPrs;
    expect(pr?.title).toBe(`chore(release): ${PACKAGE_NAME}@1.0.1`);
    expect(await git(fixture.root, "log", "-1", "--format=%s", RELEASE_BRANCH)).toBe(pr?.title ?? "");
    expect(await git(fixture.root, "log", "-1", "--format=%b", RELEASE_BRANCH)).toBe(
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
    expect(await git(fixture.root, "--git-dir", fixture.remote, "rev-parse", RELEASE_BRANCH)).toBe(
      await git(fixture.root, "rev-parse", RELEASE_BRANCH),
    );
  });

  test("builds the release from the base branch config and records the cut commit as the baseline", async () => {
    const config = makeConfig(fixture.root);
    config.set("changelog", { ...config.get("changelog"), filename: "HISTORY.md" });
    await pushFixture();
    const cut = await git(fixture.root, "rev-parse", "origin/main");
    config.set("changelog", { ...config.get("changelog"), filename: "CHANGES.md" });
    await Bun.$`git commit -qam "rename history on the feature branch"`.quiet();

    await releasePr(false);

    const releaseFiles = (await git(fixture.root, "ls-tree", "-r", "--name-only", RELEASE_BRANCH)).split("\n");
    expect(releaseFiles).toContain("packages/foo/HISTORY.md");
    expect(releaseFiles).not.toContain("packages/foo/CHANGES.md");
    const prepared = JSON.parse(await git(fixture.root, "show", `${RELEASE_BRANCH}:.sisyphus/config.json`));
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

    const releaseFiles = (await git(fixture.root, "ls-tree", "-r", "--name-only", RELEASE_BRANCH)).split("\n");
    const prepared = JSON.parse(await git(fixture.root, "show", `${RELEASE_BRANCH}:.sisyphus/config.json`));
    expect(prepared.currentRelease.stoneIds).toEqual(["0001-testtest"]);
    expect(releaseFiles).not.toContain("release/stones/0001-testtest.json");
    expect(releaseFiles).toContain(`release-meta/released/${prepared.currentRelease.timestamp}/0001-testtest.json`);
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");

    await Bun.$`git checkout -q ${RELEASE_BRANCH}`.quiet();
    expect(await hashReleaseSource(...getReleaseMetadataPaths(makeConfig(fixture.root)))).toBe(
      prepared.currentRelease.sourceHash,
    );
  });

  test("staging failure prevents a release commit, push, and provider progression", async () => {
    writeFileSync(join(fixture.root, ".gitignore"), "CHANGELOG.md\n");
    await pushFixture();
    const base = await git(fixture.root, "rev-parse", "HEAD");
    const remoteRefs = await git(fixture.root, "ls-remote", "--heads", "origin");
    const stonesBefore = readdirSync(join(fixture.root, ".sisyphus/stones"));
    const failure = await releasePr(false).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain("ignored by one of your .gitignore files");
    expect(await git(fixture.root, "rev-parse", RELEASE_BRANCH)).toBe(base);
    expect(await git(fixture.root, "ls-remote", "--heads", "origin")).toBe(remoteRefs);
    expect(providerCalls).toEqual([]);
    expect(await git(fixture.root, "branch", "--show-current")).toBe("feature");
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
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

    expect(await git(fixture.root, "branch", "--show-current")).toBe("feature");
    expect(readFileSync(join(fixture.root, "local-data/notes.txt"), "utf8")).toBe("irreplaceable\n");
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
    expect(readdirSync(join(fixture.root, ".sisyphus/stones"))).toEqual(stonesBefore);
    expect(existsSync(join(fixture.root, ".sisyphus/released"))).toBe(false);
  });

  test("the GitHub stone commit pushes only the new stone to the base branch from a detached checkout", async () => {
    const templatePath = join(import.meta.dir, "../../src/ci/templates/github/sis-create-stone.yml");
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

    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
    expect(await git(fixture.root, "rev-parse", "origin/feature")).toBe(await git(fixture.root, "rev-parse", "HEAD"));
    expect(await git(fixture.root, "log", "-1", "--format=%s", "origin/feature")).toBe("chore: add stone from PR #42");
    expect(await git(fixture.root, "diff", "--name-status", "HEAD^", "HEAD")).toBe(
      `A\t.sisyphus/stones/${stone.id}.json`,
    );
    expect(JSON.parse(await git(fixture.root, "show", `HEAD:.sisyphus/stones/${stone.id}.json`)).id).toBe(stone.id);
    expect(await git(fixture.root, "show", "HEAD:.sisyphus/config.json")).not.toContain(stone.id);
  });
});

describe("roll --pr flags", () => {
  const setupFixture = releaseFixtureFactory();
  let fixture: Fixture;

  beforeEach(async () => {
    fixture = await setupFixture(false);
  });

  test.each<[Partial<RollArgs>, string]>([
    [{ abort: true }, "--abort"],
    [{ resume: true }, "--resume"],
    [{ publishOnly: true }, "--publish-only"],
    [{ changelog: false }, "--changelog"],
    [{ createRelease: true }, "--create-release"],
    [{ npm: true }, "--npm"],
    [{ push: false }, "--push"],
    [{ tags: true }, "--tags"],
    [{ yes: true }, "--yes"],
  ])("%j is a usage error before the provider or git runs", async (args, flag) => {
    const head = await git(fixture.root, "rev-parse", "HEAD");
    let loaded = false;
    const loader: ProviderLoader = async () => {
      loaded = true;
      throw new Error("the provider must not load");
    };

    const error = await rollPr(loader, makeConfig(fixture.root), args).catch((failure: unknown) => failure);

    expect(error).toBeInstanceOf(UsageError);
    expect((error as UsageError).message).toBe(`--pr cannot be combined with ${flag}`);
    expect(loaded).toBe(false);
    expect(await git(fixture.root, "rev-parse", "HEAD")).toBe(head);
    expect(await git(fixture.root, "status", "--porcelain")).toBe("");
  });

  test("CLI exits 2 for --pr with another roll option", async () => {
    const result = await runSis(["roll", "--pr", "--push", "--json"], { cwd: fixture.root, env: isolatedGitEnv() });

    expect(result.exitCode).toBe(2);
    expect(JSON.parse(result.stdout).error).toMatchObject({ message: "--pr cannot be combined with --push" });
  });

  test("CLI failure prints the failure document, not a release report", async () => {
    writeFileSync(join(fixture.root, "dirty.txt"), "uncommitted\n");

    const result = await runSis(["roll", "--pr", "--json"], { cwd: fixture.root, env: isolatedGitEnv() });

    expect(result.exitCode).toBe(1);
    const document = JSON.parse(result.stdout);
    expect(Object.keys(document)).toEqual(["error"]);
    expect(document).not.toHaveProperty("status");
  });
});
