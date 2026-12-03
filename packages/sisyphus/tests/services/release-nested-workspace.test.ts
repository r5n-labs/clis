import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { git } from "@r5n/cli-core/testing";
import {
  type Fixture,
  makeConfig,
  PACKAGE_FILE,
  PACKAGE_NAME,
  STONE_FILE,
  setupReleaseFixture,
} from "../helpers/release-orchestrator";
import { runRollJson } from "../helpers/roll";

const COMMIT_ONLY = { changelog: false, createRelease: false, npm: false, push: false, tags: false };

describe("roll from a nested workspace", () => {
  const originalCwd = process.cwd();
  let repository: string | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (repository) rmSync(repository, { force: true, recursive: true });
    repository = undefined;
  });

  test("names the repository root instead of failing with a raw filesystem error", async () => {
    repository = mkdtempSync(join(tmpdir(), "sisyphus-nested-"));
    const workspace = join(repository, "js");
    mkdirSync(join(workspace, "packages/foo"), { recursive: true });
    mkdirSync(join(workspace, ".sisyphus/stones"), { recursive: true });
    writeFileSync(join(workspace, "package.json"), JSON.stringify({ name: "nested", workspaces: ["packages/*"] }));
    writeFileSync(join(workspace, PACKAGE_FILE), JSON.stringify({ name: PACKAGE_NAME, version: "1.0.0" }));
    writeFileSync(join(workspace, ".sisyphus/config.json"), JSON.stringify({ commit: { author: "", email: "" } }));
    writeFileSync(
      join(workspace, STONE_FILE),
      JSON.stringify({ id: "0001-testtest", message: "fix", patch: [PACKAGE_NAME] }),
    );
    await Bun.$`git init -q -b main && git -c user.name=T -c user.email=t@example.com -c commit.gpgsign=false commit -q --allow-empty -m init && git add -A && git -c user.name=T -c user.email=t@example.com -c commit.gpgsign=false commit -q -m add`
      .cwd(repository)
      .quiet();
    process.chdir(workspace);

    const { error } = await runRollJson(makeConfig(workspace), COMMIT_ONLY);

    if (!(error instanceof Exit)) throw new Error(`Expected an Exit, got ${String(error)}`);
    expect(error._tag).toBe("NotRepositoryRoot");
    expect(error.message).toContain("Releases must run from the Git repository root");
    expect(existsSync(join(workspace, STONE_FILE))).toBe(true);
  });
});

describe("roll preflight", () => {
  const originalCwd = process.cwd();
  let fixture: Fixture | undefined;

  afterEach(() => {
    process.chdir(originalCwd);
    if (fixture) {
      rmSync(fixture.root, { force: true, recursive: true });
      rmSync(fixture.remote, { force: true, recursive: true });
    }
    fixture = undefined;
  });

  test("rejects an invalid release build config before bumping versions or committing", async () => {
    fixture = await setupReleaseFixture(false);
    const { root } = fixture;
    process.chdir(root);
    const head = await git(root, "rev-parse", "HEAD");

    const { error } = await runRollJson(makeConfig(root, { outputs: ["../outside/**"] }), {
      ...COMMIT_ONLY,
      npm: true,
    });

    if (!(error instanceof Exit)) throw new Error(`Expected an Exit, got ${String(error)}`);
    expect(error.message).toBe("Invalid release.build.outputs entry: ../outside/**");
    expect(await git(root, "rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(root, STONE_FILE))).toBe(true);
  });
});
