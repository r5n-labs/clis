import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { Exit, log } from "@r5n/cli-core";
import { git } from "@r5n/cli-core/testing";
import {
  type Fixture,
  makeConfig,
  PACKAGE_NAME,
  RELEASE_TAG,
  releaseFixtureFactory,
} from "../helpers/release-orchestrator";
import {
  allowLocalSubmodules,
  BASE_BRANCH,
  landCommit,
  originRefs,
  preparedTimestamp,
  prepareSoundRelease,
  prepareStaleRelease,
  publishOnlyPreview,
  RELEASE_BRANCH,
  RELEASE_TITLE,
  type RecordingProvider,
  recordingProvider,
  rollPr,
  shortSha,
  squashMergeRelease,
  worktreeCount,
  writeExtraArchivedStone,
} from "../helpers/stale-release";

const CARRIED_SECTION = "## Unpublished release carried forward";
const CARRY_WARNING = "carrying its stones into this release";
const FIX_FILE = "packages/foo/index.ts";
const UNRECORDED_TIMESTAMP = "2026-01-01T00-00-00-000Z";
const UNKNOWN_HASH = "0".repeat(64);
const LOCAL_SETTINGS = "private local settings\n";
const SUBMODULE_PATH = "vendor/lib";
const CONFIG_FILE = ".sisyphus/config.json";
const PENDING_DIR = ".sisyphus/stones";

async function failureOf(run: Promise<unknown>): Promise<Exit> {
  const failure = await run.then(
    () => null,
    (error: unknown) => error,
  );
  if (!(failure instanceof Exit)) throw new Error(`Expected an Exit, got ${String(failure)}`);
  return failure;
}

describe("roll --pr after a release that can never be published", () => {
  const setupFixture = releaseFixtureFactory();
  const clones: string[] = [];
  let fixture: Fixture;
  let recording: RecordingProvider;
  let warnings: string[];
  let restoreWarn: () => void;

  beforeEach(async () => {
    fixture = await setupFixture(false);
    recording = recordingProvider();
    warnings = [];
    const spy = spyOn(log, "warn").mockImplementation((message: string) => {
      warnings.push(stripVTControlCharacters(message));
    });
    restoreWarn = () => spy.mockRestore();
  });

  afterEach(() => {
    restoreWarn();
    for (const clone of clones.splice(0)) rmSync(clone, { force: true, recursive: true });
  });

  async function checkoutState(root = fixture.root) {
    return {
      branch: await git(root, "branch", "--show-current"),
      head: await git(root, "rev-parse", "HEAD"),
      origin: await originRefs(fixture.remote),
      status: await git(root, "status", "--porcelain", "--untracked-files=all"),
      worktrees: await worktreeCount(root),
    };
  }

  async function cloneOrigin(...options: string[]): Promise<string> {
    const clone = mkdtempSync(join(tmpdir(), "sisyphus-clone-"));
    clones.push(clone);
    await Bun.$`git clone -q ${options} --branch ${BASE_BRANCH} ${`file://${fixture.remote}`} ${clone}`.quiet();
    await Bun.$`git config core.hooksPath ${join(clone, ".git/no-hooks")}`.cwd(clone).quiet();
    process.chdir(clone);
    return clone;
  }

  async function configureIdentity(repository: string): Promise<void> {
    await Bun.$`git config user.email sisyphus@test.local`.cwd(repository).quiet();
    await Bun.$`git config user.name "Sisyphus Test"`.cwd(repository).quiet();
    await Bun.$`git config commit.gpgsign false`.cwd(repository).quiet();
  }

  async function addLocalSubmodule(root: string): Promise<string> {
    const library = mkdtempSync(join(tmpdir(), "sisyphus-submodule-"));
    clones.push(library);
    await Bun.$`git init -q -b main`.cwd(library).quiet();
    await configureIdentity(library);
    writeFileSync(join(library, "lib.txt"), "one\n");
    await Bun.$`git add lib.txt`.cwd(library).quiet();
    await Bun.$`git commit -q --no-verify -m one`.cwd(library).quiet();
    await Bun.$`git submodule add -q ${library} ${SUBMODULE_PATH}`.cwd(root).quiet();
    await landCommit(root, {}, "chore: vendor a library");
    return library;
  }

  async function mergeStaleReleaseBranch(root: string, subject: string): Promise<{ merge: string; timestamp: string }> {
    await rollPr(root, recording);
    const timestamp = await preparedTimestamp(root);
    await landCommit(root, { "unrelated.txt": "changed after the cut\n" }, "ci: change an unrelated file");
    await Bun.$`git merge -q --no-ff -m ${subject} ${RELEASE_BRANCH}`.quiet();
    await Bun.$`git push -q origin HEAD:${BASE_BRANCH}`.quiet();
    return { merge: await git(root, "rev-parse", "HEAD"), timestamp };
  }

  function pullMergeWarning(merge: string, other: string, timestamp: string): string {
    const short = shortSha(merge);
    return `${short} took release ${timestamp} in from another line, whose commit ${shortSha(other)} could publish it, so ${short} is taken for a pull merge after a sound release and the release is not carried; if publish-only refuses it at ${short}, copy the stones in .sisyphus/released/${timestamp} to ${PENDING_DIR} and remove currentRelease from ${CONFIG_FILE} on ${BASE_BRANCH}, so that the next release PR carries them`;
  }

  async function commitLocally(root: string, message: string): Promise<void> {
    await Bun.$`git add -A`.cwd(root).quiet();
    await Bun.$`git commit -q --no-verify -m ${message}`.cwd(root).quiet();
  }

  async function landFixFromAnotherClone(): Promise<string> {
    const clone = mkdtempSync(join(tmpdir(), "sisyphus-clone-"));
    clones.push(clone);
    await Bun.$`git clone -q --branch ${BASE_BRANCH} ${`file://${fixture.remote}`} ${clone}`.quiet();
    await Bun.$`git config core.hooksPath ${join(clone, ".git/no-hooks")}`.cwd(clone).quiet();
    await configureIdentity(clone);
    return landCommit(clone, { [FIX_FILE]: "export const fixed = true;\n" }, "fix: repair foo");
  }

  async function rollPrWithBody(root: string, dryRun: boolean) {
    const lines: string[] = [];
    const spy = spyOn(log, "info").mockImplementation((message: string) => {
      lines.push(stripVTControlCharacters(message));
    });
    try {
      const document = await rollPr(root, recording, dryRun);
      return { body: dryRun ? lines.join("\n") : (recording.created.at(-1)?.body ?? ""), document };
    } finally {
      spy.mockRestore();
    }
  }

  async function expectFollowUpPreparedFromBase(root: string, dryRun: boolean): Promise<void> {
    const fix = await landFixFromAnotherClone();

    const { body, document } = await rollPrWithBody(root, dryRun);

    expect(document).not.toHaveProperty("carried");
    expect(document).toMatchObject({
      status: dryRun ? "dry-run" : "created",
      stones: [expect.stringMatching(/^0001-/)],
    });
    expect(body).toContain(`Prepared from \`${BASE_BRANCH}\` at \`${shortSha(fix)}\``);
    expect(body).not.toContain(CARRIED_SECTION);
    expect(warnings.filter((warning) => warning.includes(CARRY_WARNING))).toEqual([]);
    expect(await git(root, "branch", "--show-current")).toBe("feature");
    expect(await worktreeCount(root)).toBe(1);
  }

  async function loseAndRestoreArchivedStone(root: string, timestamp: string): Promise<void> {
    const archive = `.sisyphus/released/${timestamp}`;
    const [stone = ""] = (await git(root, "ls-tree", "--name-only", `HEAD:${archive}`)).split("\n");
    const path = `${archive}/${stone}`;
    const content = readFileSync(join(root, path), "utf8");
    await Bun.$`git rm -q ${path}`.quiet();
    await landCommit(root, {}, "chore: lose an archived stone");
    await landCommit(root, { [path]: content }, "chore: restore the archived stone");
  }

  test("carries the stones of a release merged after the base moved into a new release PR", async () => {
    const { root } = fixture;
    const { commit: stale, timestamp } = await prepareStaleRelease(root, recording);
    const oldArchive = await git(root, "rev-parse", `HEAD:.sisyphus/released/${timestamp}`);
    expect((await publishOnlyPreview(root)).error).toMatchObject({
      message: "Current checkout does not match the prepared release source",
    });

    const document = await rollPr(root, recording);

    expect(document).toMatchObject({
      carried: {
        commit: stale,
        packages: [{ name: PACKAGE_NAME, version: "1.0.1" }],
        reason: "ReleaseSourceChanged",
        timestamp,
      },
      packages: [{ name: PACKAGE_NAME, newVersion: "1.0.2", version: "1.0.1" }],
      status: "created",
      stones: ["0001-testtest"],
    });
    expect(warnings).toContainEqual(
      `${shortSha(stale)} merged ${PACKAGE_NAME}@1.0.1 after ${BASE_BRANCH} moved past its cut, so it can never be published (ReleaseSourceChanged); ${CARRY_WARNING}`,
    );
    const carriedTimestamp = await preparedTimestamp(root);
    expect(carriedTimestamp).not.toBe(timestamp);
    const prepared = JSON.parse(await git(root, "show", `${RELEASE_BRANCH}:.sisyphus/config.json`)).currentRelease;
    expect(prepared.stoneIds).toEqual(["0001-testtest"]);
    expect(prepared.packages).toEqual({ [PACKAGE_NAME]: { newVersion: "1.0.2", oldVersion: "1.0.1" } });
    const files = (await git(root, "ls-tree", "-r", "--name-only", RELEASE_BRANCH)).split("\n");
    expect(files).toContain(`.sisyphus/released/${carriedTimestamp}/0001-testtest.json`);
    expect(files.filter((file) => file.startsWith(".sisyphus/stones/"))).toEqual([]);
    expect(await git(root, "rev-parse", `${RELEASE_BRANCH}:.sisyphus/released/${timestamp}`)).toBe(oldArchive);
    const body = recording.created.at(-1)?.body ?? "";
    expect(body).toContain(`Prepared from \`${BASE_BRANCH}\` at \`${shortSha(stale)}\``);
    expect(body).toContain(CARRIED_SECTION);
    expect(body).toContain(`\`${shortSha(stale)}\``);
    expect(body).toContain(`\`${PACKAGE_NAME}@1.0.1\``);

    await squashMergeRelease(root, `chore(release): ${PACKAGE_NAME}@1.0.2`);
    const published = await publishOnlyPreview(root);
    expect(published.error).toBeNull();
    expect(published.reports[0]).toMatchObject({ mode: "publish-only", status: "planned" });
    expect(await rollPr(root, recording)).toEqual({ status: "skipped" });
  });

  test("plans the carried stones and a later package commit together and restores the checkout", async () => {
    const { root } = fixture;
    const { commit: stale } = await prepareStaleRelease(root, recording);
    const fix = await landCommit(root, { [FIX_FILE]: "export const fixed = true;\n" }, "fix: repair foo");
    await Bun.$`git checkout -qb feature`.quiet();

    const document = await rollPr(root, recording);

    expect(document).toMatchObject({
      carried: { commit: stale, reason: "ReleaseSourceChanged" },
      packages: [{ name: PACKAGE_NAME, newVersion: "1.0.2", version: "1.0.1" }],
      status: "created",
    });
    expect(document.stones).toEqual(["0001-testtest", expect.stringMatching(/^0002-/)]);
    expect(recording.created.at(-1)?.body).toContain(`Prepared from \`${BASE_BRANCH}\` at \`${shortSha(fix)}\``);
    expect(await git(root, "branch", "--show-current")).toBe("feature");
    expect(await git(root, "status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(await worktreeCount(root)).toBe(1);
  });

  test("never carries a sound release, at the tip or after later commits", async () => {
    const { remote, root } = fixture;
    await prepareSoundRelease(root, recording);
    const releaseBranch = () => git(remote, "rev-parse", RELEASE_BRANCH);
    const pushed = await releaseBranch();

    expect(await rollPr(root, recording)).toEqual({ status: "skipped" });
    expect(await releaseBranch()).toBe(pushed);
    await landCommit(root, { "unrelated.txt": "after the release\n" }, "ci: change an unrelated file");
    expect(await rollPr(root, recording)).toEqual({ status: "skipped" });
    expect(await releaseBranch()).toBe(pushed);
    const fix = await landCommit(root, { [FIX_FILE]: "export const fixed = true;\n" }, "fix: repair foo");

    const document = await rollPr(root, recording);

    expect(document).not.toHaveProperty("carried");
    expect(document).toMatchObject({
      packages: [{ name: PACKAGE_NAME, newVersion: "1.0.2", version: "1.0.1" }],
      status: "created",
    });
    expect(document.stones).toEqual([expect.stringMatching(/^0001-/)]);
    const body = recording.created.at(-1)?.body ?? "";
    expect(body).toContain(`Prepared from \`${BASE_BRANCH}\` at \`${shortSha(fix)}\``);
    expect(body).not.toContain(CARRIED_SECTION);
    expect(warnings.filter((warning) => warning.includes(CARRY_WARNING))).toEqual([]);
  });

  test("never carries a sound release that a pull merge took in from another line", async () => {
    const { root } = fixture;
    const { commit: sound, timestamp } = await prepareSoundRelease(root, recording);
    await Bun.$`git checkout -qb local ${`${sound}^1`}`.quiet();
    writeFileSync(join(root, "unrelated.txt"), "local work made before pulling\n");
    await Bun.$`git commit -q --no-verify -am ${"ci: change an unrelated file locally"}`.quiet();
    await Bun.$`git merge -q --no-ff -m ${`Merge branch '${BASE_BRANCH}' of origin`} ${BASE_BRANCH}`.quiet();
    const merge = await git(root, "rev-parse", "HEAD");
    await Bun.$`git push -q origin HEAD:${BASE_BRANCH}`.quiet();
    await Bun.$`git checkout -q ${BASE_BRANCH}`.quiet();
    await Bun.$`git merge -q --ff-only local`.quiet();

    expect(await rollPr(root, recording)).toEqual({ status: "skipped" });
    expect(warnings).toContainEqual(pullMergeWarning(merge, sound, timestamp));
  });

  test.each([
    `Merge branch '${RELEASE_BRANCH}' into '${BASE_BRANCH}'`,
    `Merge pull request #42 from owner/${RELEASE_BRANCH}`,
    `${RELEASE_TITLE} (#42)`,
  ])("carries a stale release merged through a merge commit of the release branch titled %p", async (subject) => {
    const { root } = fixture;
    const { merge, timestamp } = await mergeStaleReleaseBranch(root, subject);

    const document = await rollPr(root, recording);

    expect(document).toMatchObject({
      carried: { commit: merge, reason: "ReleaseSourceChanged", timestamp },
      status: "created",
    });
    expect(document.stones).toContain("0001-testtest");
  });

  test("warns how to carry by hand a stale release branch merged under a subject that names neither it nor the release", async () => {
    const { root } = fixture;
    const { merge, timestamp } = await mergeStaleReleaseBranch(root, "Land the release (#42)");
    const [prepared = ""] = (await git(root, "rev-list", "--parents", "-n", "1", merge)).split(" ").slice(2);

    expect(await rollPr(root, recording)).toEqual({ status: "skipped" });
    expect(warnings).toContainEqual(pullMergeWarning(merge, prepared, timestamp));

    const archive = join(root, `.sisyphus/released/${timestamp}`);
    mkdirSync(join(root, PENDING_DIR), { recursive: true });
    for (const stone of readdirSync(archive)) copyFileSync(join(archive, stone), join(root, PENDING_DIR, stone));
    makeConfig(root).delete("currentRelease");
    await landCommit(root, {}, "chore: carry the stranded release by hand");

    const document = await rollPr(root, recording);

    expect(document).not.toHaveProperty("carried");
    expect(document).toMatchObject({
      packages: [{ name: PACKAGE_NAME, newVersion: "1.0.2", version: "1.0.1" }],
      status: "created",
      stones: ["0001-testtest"],
    });
  });

  test("judges and names the commit that first added the archive, not a later commit that restored a file of it", async () => {
    const { root } = fixture;
    const { timestamp: sound } = await prepareSoundRelease(root, recording);
    await landCommit(root, { "unrelated.txt": "after the release\n" }, "ci: change an unrelated file");
    await loseAndRestoreArchivedStone(root, sound);

    expect(await rollPr(root, recording)).toEqual({ status: "skipped" });

    await landCommit(root, { [FIX_FILE]: "export const fixed = true;\n" }, "fix: repair foo");
    const { commit: stale, timestamp } = await prepareStaleRelease(root, recording);
    await loseAndRestoreArchivedStone(root, timestamp);

    expect(await rollPr(root, recording)).toMatchObject({
      carried: { commit: stale, reason: "ReleaseSourceChanged", timestamp },
      status: "created",
    });
  });

  test.each([false, true])(
    "judges the merging commit in its own worktree and keeps an ignored local file that it tracks (dry run %p)",
    async (dryRun) => {
      const { root } = fixture;
      await landCommit(root, { "local.cfg": "template\n" }, "chore: track a local config template");
      const { commit: stale } = await prepareStaleRelease(root, recording);
      await Bun.$`git rm -q --cached local.cfg`.quiet();
      await landCommit(root, { ".gitignore": "local.cfg\n" }, "chore: stop tracking the local config");
      writeFileSync(join(root, "local.cfg"), LOCAL_SETTINGS);

      const document = await rollPr(root, recording, dryRun);

      expect(document).toMatchObject({ carried: { commit: stale, reason: "ReleaseSourceChanged" } });
      expect(readFileSync(join(root, "local.cfg"), "utf8")).toBe(LOCAL_SETTINGS);
      expect(await git(root, "branch", "--show-current")).toBe(BASE_BRANCH);
      expect(await worktreeCount(root)).toBe(1);
    },
  );

  test("never carries a sound release because of local files that a later ignore rule hides", async () => {
    const { root } = fixture;
    await prepareSoundRelease(root, recording);
    await landCommit(root, { ".gitignore": "scratch/\n" }, "chore: ignore scratch notes");
    const fix = await landCommit(root, { [FIX_FILE]: "export const fixed = true;\n" }, "fix: repair foo");
    mkdirSync(join(root, "scratch"));
    writeFileSync(join(root, "scratch/notes.txt"), "local notes\n");

    const document = await rollPr(root, recording);

    expect(document).not.toHaveProperty("carried");
    expect(document).toMatchObject({ status: "created", stones: [expect.stringMatching(/^0001-/)] });
    expect(recording.created.at(-1)?.body).toContain(`Prepared from \`${BASE_BRANCH}\` at \`${shortSha(fix)}\``);
    expect(await worktreeCount(root)).toBe(1);
  });

  test.each([false, true])(
    "never carries a sound release at the base tip because of local files that only the current branch ignores (dry run %p)",
    async (dryRun) => {
      const { root } = fixture;
      await prepareSoundRelease(root, recording);
      await Bun.$`git checkout -qb feature`.quiet();
      writeFileSync(join(root, ".gitignore"), "scratch/\n");
      await commitLocally(root, "chore: ignore my scratch notes");
      mkdirSync(join(root, "scratch"));
      writeFileSync(join(root, "scratch/notes.txt"), "local notes\n");
      const before = await checkoutState();

      expect(await rollPr(root, recording, dryRun)).toEqual({ status: "skipped" });
      expect(await checkoutState()).toEqual(before);
      expect(existsSync(join(root, "scratch/notes.txt"))).toBe(true);
      expect(warnings.filter((warning) => warning.includes(CARRY_WARNING))).toEqual([]);
      expect(recording.created).toHaveLength(1);

      await expectFollowUpPreparedFromBase(root, dryRun);
      expect(readFileSync(join(root, "scratch/notes.txt"), "utf8")).toBe("local notes\n");
    },
  );

  test.each([false, true])(
    "neither fails nor carries a sound release at the base tip because of the current branch's submodule commit (dry run %p)",
    async (dryRun) => {
      const { root } = fixture;
      const restoreProtocol = allowLocalSubmodules();
      try {
        const library = await addLocalSubmodule(root);
        await prepareSoundRelease(root, recording);
        writeFileSync(join(library, "lib.txt"), "two\n");
        await Bun.$`git commit -q --no-verify -am two`.cwd(library).quiet();
        await Bun.$`git checkout -qb feature`.quiet();
        await Bun.$`git pull -q origin main`.cwd(join(root, SUBMODULE_PATH)).quiet();
        await commitLocally(root, "chore: try a newer library");
        const before = await checkoutState();

        expect(await rollPr(root, recording, dryRun)).toEqual({ status: "skipped" });
        expect(await checkoutState()).toEqual(before);
        expect(recording.created).toHaveLength(1);

        await expectFollowUpPreparedFromBase(root, true);
        expect(await git(root, "status", "--porcelain", "--untracked-files=all")).toBe(before.status);
      } finally {
        restoreProtocol();
      }
    },
  );

  test("checks out the submodules of the merging commit in its worktree", async () => {
    const { root } = fixture;
    const restoreProtocol = allowLocalSubmodules();
    try {
      const library = await addLocalSubmodule(root);
      await prepareSoundRelease(root, recording);
      writeFileSync(join(library, "lib.txt"), "two\n");
      await Bun.$`git commit -q --no-verify -am two`.cwd(library).quiet();
      await Bun.$`git pull -q origin main`.cwd(join(root, SUBMODULE_PATH)).quiet();
      await landCommit(root, {}, "chore: update the vendored library");
      const fix = await landCommit(root, { [FIX_FILE]: "export const fixed = true;\n" }, "fix: repair foo");

      const document = await rollPr(root, recording);

      expect(document).not.toHaveProperty("carried");
      expect(document).toMatchObject({
        packages: [{ name: PACKAGE_NAME, newVersion: "1.0.2", version: "1.0.1" }],
        status: "created",
      });
      expect(recording.created.at(-1)?.body).toContain(`Prepared from \`${BASE_BRANCH}\` at \`${shortSha(fix)}\``);
      expect(await worktreeCount(root)).toBe(1);
    } finally {
      restoreProtocol();
    }
  });

  test("carries a release whose plan was edited before it was merged with ReleasePlanChanged", async () => {
    const { root } = fixture;
    await rollPr(root, recording);
    const timestamp = await preparedTimestamp(root);
    const commit = await squashMergeRelease(root, RELEASE_TITLE, () => {
      const config = makeConfig(root);
      const current = config.get("currentRelease");
      if (current) config.set("currentRelease", { ...current, planHash: UNKNOWN_HASH });
    });

    expect(await rollPr(root, recording)).toMatchObject({
      carried: { commit, reason: "ReleasePlanChanged", timestamp },
      status: "created",
      stones: ["0001-testtest"],
    });
  });

  test("leaves a release whose tags are all on origin to the release workflow, and carries it once they are gone", async () => {
    const { root } = fixture;
    const config = makeConfig(root);
    config.set("release", { ...config.get("release"), tags: true });
    await landCommit(root, {}, "chore: tag releases");
    const { commit: stale } = await prepareStaleRelease(root, recording);
    await Bun.$`git tag ${RELEASE_TAG} ${stale}`.quiet();
    await Bun.$`git push -q origin refs/tags/${RELEASE_TAG}`.quiet();

    expect(await rollPr(root, recording)).toEqual({ status: "skipped" });

    await Bun.$`git push -q origin :refs/tags/${RELEASE_TAG}`.quiet();
    expect(await rollPr(root, recording)).toMatchObject({ carried: { commit: stale }, status: "created" });
  });

  test("previews the carry without pushing, creating the release branch or moving the checkout", async () => {
    const { root } = fixture;
    const { commit: stale } = await prepareStaleRelease(root, recording);
    await landCommit(root, { "unrelated.txt": "changed again\n" }, "ci: change the unrelated file again");
    const clone = await cloneOrigin();
    await Bun.$`git checkout -qb feature`.quiet();
    const before = await checkoutState(clone);
    const localBranches = await git(clone, "show-ref", "--heads");

    const document = await rollPr(clone, recording, true);

    expect(document).toMatchObject({
      carried: { commit: stale, reason: "ReleaseSourceChanged" },
      status: "dry-run",
      stones: ["0001-testtest"],
    });
    expect(await checkoutState(clone)).toEqual(before);
    expect(localBranches).not.toContain(RELEASE_BRANCH);
    expect(await git(clone, "show-ref", "--heads")).toBe(localBranches);
    expect(recording.created).toHaveLength(1);
  });

  test.each([
    {
      amend: async (root: string) => {
        writeExtraArchivedStone(root, await preparedTimestamp(root));
      },
      cause: "does not match currentRelease",
      name: "an archive that does not match the recorded stones",
      restore: false,
    },
    {
      amend: (root: string) => makeConfig(root).delete("currentRelease"),
      cause: "No currentRelease found in config",
      name: "no currentRelease at the commit that merged it",
      restore: true,
    },
  ])("fails closed with UnpublishedReleaseUnreadable for $name", async ({ amend, cause, restore }) => {
    const { root } = fixture;
    const { timestamp } = await prepareStaleRelease(root, recording, () => amend(root));
    const restored = await git(root, "show", `${RELEASE_BRANCH}:.sisyphus/config.json`);
    if (restore) await landCommit(root, { ".sisyphus/config.json": `${restored}\n` }, "chore: restore the release");
    await Bun.$`git checkout -qb feature`.quiet();
    const before = await checkoutState();

    const failure = await failureOf(rollPr(root, recording));

    expect(failure._tag).toBe("UnpublishedReleaseUnreadable");
    expect(failure.message).toBe(`Release ${timestamp} can never be published and its archived stones cannot be read`);
    expect(failure.hint).toContain(`Restore .sisyphus/released/${timestamp} on ${BASE_BRANCH}`);
    expect(failure.hint).toContain("0001-testtest");
    expect(failure.hint).toContain(`remove currentRelease from ${CONFIG_FILE} on ${BASE_BRANCH}`);
    expect(String((failure.cause as Error | undefined)?.message)).toContain(cause);
    expect(await checkoutState()).toEqual(before);
    expect(recording.created).toHaveLength(1);
  });

  test("carries the release once its archive is restored on the base, as the failure's hint says", async () => {
    const { root } = fixture;
    let extra = "";
    const { commit: stale, timestamp } = await prepareStaleRelease(root, recording, async () => {
      extra = writeExtraArchivedStone(root, await preparedTimestamp(root));
    });
    expect((await failureOf(rollPr(root, recording)))._tag).toBe("UnpublishedReleaseUnreadable");
    await Bun.$`git rm -q ${extra}`.quiet();
    await landCommit(root, {}, "chore: restore the release archive");

    expect(await rollPr(root, recording)).toMatchObject({
      carried: { commit: stale, reason: "ReleaseSourceChanged", timestamp },
      status: "created",
      stones: ["0001-testtest"],
    });
  });

  test("lets any other failure at the merging commit through unchanged and restores the checkout", async () => {
    const { root } = fixture;
    await prepareStaleRelease(root, recording, () =>
      writeFileSync(join(root, ".sisyphus/config.json"), "{ not json\n"),
    );
    const restored = await git(root, "show", `${RELEASE_BRANCH}:.sisyphus/config.json`);
    await landCommit(root, { ".sisyphus/config.json": `${restored}\n` }, "chore: repair the config");
    await Bun.$`git checkout -qb feature`.quiet();
    const before = await checkoutState();

    const failure = await failureOf(rollPr(root, recording));

    expect(failure._tag).toBe("ConfigError");
    expect(failure.message).toStartWith("Cannot read config at ");
    expect(await checkoutState()).toEqual(before);
    expect(recording.created).toHaveLength(1);
  });

  test("fails closed with ReleaseCommitNotFound when no commit added the release's archive", async () => {
    const { root } = fixture;
    makeConfig(root).set("currentRelease", {
      packages: { [PACKAGE_NAME]: { newVersion: "1.0.1", oldVersion: "1.0.0" } },
      planHash: UNKNOWN_HASH,
      sourceHash: UNKNOWN_HASH,
      stoneIds: ["0001-testtest"],
      timestamp: UNRECORDED_TIMESTAMP,
    });
    await landCommit(root, {}, "chore: record a release by hand");
    await Bun.$`git checkout -qb feature`.quiet();
    const before = await checkoutState();

    const failure = await failureOf(rollPr(root, recording));

    expect(failure._tag).toBe("ReleaseCommitNotFound");
    expect(failure.message).toBe(`Cannot find the commit that merged release ${UNRECORDED_TIMESTAMP}`);
    expect(failure.hint).toContain(`git fetch --unshallow origin ${BASE_BRANCH}`);
    expect(failure.hint).toContain(`remove currentRelease from ${CONFIG_FILE} on ${BASE_BRANCH}`);
    expect(await checkoutState()).toEqual(before);
    expect(recording.created).toEqual([]);
  });

  test("fails closed with ReleaseCommitNotFound when only a shallow boundary adds the release's archive", async () => {
    const { remote, root } = fixture;
    const { timestamp } = await prepareStaleRelease(root, recording);
    await landCommit(root, { "unrelated.txt": "after the release\n" }, "ci: change an unrelated file again");
    const clone = await cloneOrigin("--depth", "1");
    const originBefore = await originRefs(remote);

    const failure = await failureOf(rollPr(clone, recording));

    expect(failure._tag).toBe("ReleaseCommitNotFound");
    expect(failure.message).toBe(`Cannot find the commit that merged release ${timestamp}`);
    expect(failure.hint).toContain(`git fetch --unshallow origin ${BASE_BRANCH}`);
    expect(await git(clone, "branch", "--show-current")).toBe(BASE_BRANCH);
    expect(await git(clone, "status", "--porcelain", "--untracked-files=all")).toBe("");
    expect(await originRefs(remote)).toBe(originBefore);
  });

  test("names dropping the unpublished release when its stones reference a package that is gone", async () => {
    const { root } = fixture;
    await prepareStaleRelease(root, recording);
    await Bun.$`git rm -rq packages/foo`.quiet();
    await landCommit(root, {}, "refactor: remove foo");

    const failure = await failureOf(rollPr(root, recording));

    expect(failure.message).toBe(`Pending stones reference unknown packages: ${PACKAGE_NAME}`);
    expect(failure.hint).toContain("Remove or update the stale stones");
    expect(failure.hint).toContain("currentRelease");
    expect(await git(root, "branch", "--show-current")).toBe(BASE_BRANCH);
    expect(await git(root, "status", "--porcelain", "--untracked-files=all")).toBe("");
  });
});
