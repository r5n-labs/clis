import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, initRepository, isolatedGitEnv } from "@r5n/cli-core/testing";
import { version as packageVersion } from "../../package.json";
import { runSis } from "../helpers/cli";
import { createWorkspaceFixture } from "../helpers/workspace";

const USAGE_EXIT_CODE = 2;
const GITHUB_ORIGIN = "https://github.com/acme/widgets.git";
const GITLAB_ORIGIN = "https://gitlab.com/acme/widgets.git";
const GITLAB_FILE = ".gitlab-ci-sisyphus.yml";
const WORKFLOWS_DIR = ".github/workflows";

let root: string;

beforeEach(() => {
  root = createWorkspaceFixture([{ name: "@fixture/foo" }], "sisyphus-init-ci-");
  initRepository(root, { commit: "chore: initial" });
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

function sis(args: string[]) {
  return runSis(args, { cwd: root, env: isolatedGitEnv() });
}

function gitlabJobs(): string[] {
  return Object.keys(Bun.YAML.parse(readFileSync(join(root, GITLAB_FILE), "utf8")) as Record<string, unknown>);
}

describe("init --ci on GitHub", () => {
  beforeEach(async () => {
    await git(root, "remote", "add", "origin", GITHUB_ORIGIN);
  });

  test("pins generated workflows to the running Sisyphus version", async () => {
    const result = await sis(["init", "--ci", "all", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(readdirSync(join(root, WORKFLOWS_DIR)).sort()).toEqual(["sis-create-stone.yml", "sis-release.yml"]);
    for (const file of readdirSync(join(root, WORKFLOWS_DIR))) {
      const content = readFileSync(join(root, WORKFLOWS_DIR, file), "utf8");
      expect(content).toContain(`@r5n/sisyphus@${packageVersion}`);
      expect(content).not.toContain("__SISYPHUS_VERSION__");
    }
  });

  test.each([
    ["create-stone", ["sis-create-stone.yml"]],
    ["release", ["sis-release.yml"]],
  ])("--ci %s writes only that workflow", async (selection, files) => {
    const result = await sis(["init", "--ci", selection, "--json"]);

    expect(result.exitCode).toBe(0);
    expect(readdirSync(join(root, WORKFLOWS_DIR))).toEqual(files);
    expect(JSON.parse(result.stdout)).toMatchObject({ dryRun: false, provider: "github" });
  });

  test("--dry-run previews over existing workflows without --yes or writing", async () => {
    await sis(["init", "--ci", "all", "--yes"]);
    const path = join(root, WORKFLOWS_DIR, "sis-release.yml");
    writeFileSync(path, "local edits\n");

    const result = await sis(["init", "--ci", "all", "--dry-run", "--json"]);

    expect(result.exitCode).toBe(0);
    const document = JSON.parse(result.stdout);
    expect(document).toMatchObject({ dryRun: true, provider: "github", sisyphusVersion: packageVersion });
    expect(document.files.some((file: { exists: boolean }) => file.exists)).toBe(true);
    expect(readFileSync(path, "utf8")).toBe("local edits\n");
  });

  test("existing workflows without --yes outside a terminal fail with WorkflowsExist and stay untouched", async () => {
    await sis(["init", "--ci", "all", "--yes"]);
    const path = join(root, WORKFLOWS_DIR, "sis-release.yml");
    writeFileSync(path, "local edits\n");

    const result = await sis(["init", "--ci", "all", "--json"]);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout).error).toMatchObject({ _tag: "WorkflowsExist" });
    expect(readFileSync(path, "utf8")).toBe("local edits\n");
  });

  test("--yes overwrites existing workflows", async () => {
    await sis(["init", "--ci", "all", "--yes"]);
    const path = join(root, WORKFLOWS_DIR, "sis-release.yml");
    writeFileSync(path, "local edits\n");

    const result = await sis(["init", "--ci", "release", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(readFileSync(path, "utf8")).toContain(`@r5n/sisyphus@${packageVersion}`);
  });
});

describe("init --ci on GitLab", () => {
  beforeEach(async () => {
    await git(root, "remote", "add", "origin", GITLAB_ORIGIN);
  });

  test("the include leaves the host pipeline's stages alone", async () => {
    const result = await sis(["init", "--ci", "all", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(gitlabJobs()).not.toContain("stages");
    expect(result.stdout).toContain("stages:");
  });

  test("a release selection keeps the create-stone jobs already in the include", async () => {
    await sis(["init", "--ci", "all", "--yes"]);
    const before = gitlabJobs();

    const result = await sis(["init", "--ci", "release", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(`${result.stdout}${result.stderr}`).toContain(
      "Keeping the create-stone jobs already in .gitlab-ci-sisyphus.yml",
    );
    expect(gitlabJobs()).toEqual(before);
    expect(gitlabJobs()).toContain("handle-merge");
    expect(gitlabJobs()).toContain("release");
  });

  test("a create-stone selection keeps the release job already in the include", async () => {
    await sis(["init", "--ci", "release", "--yes"]);
    expect(gitlabJobs()).not.toContain("handle-merge");

    const result = await sis(["init", "--ci", "create-stone", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(gitlabJobs()).toContain("handle-merge");
    expect(gitlabJobs()).toContain("release");
  });

  test("a partial selection without an include writes only the selected jobs", async () => {
    const result = await sis(["init", "--ci", "create-stone", "--yes"]);

    expect(result.exitCode).toBe(0);
    expect(gitlabJobs()).toContain("handle-merge");
    expect(gitlabJobs()).not.toContain("release");
  });
});

describe("init --ci refusals", () => {
  test("an unsupported provider exits 1 with UnsupportedCiProvider and a hint", async () => {
    await git(root, "remote", "add", "origin", "https://bitbucket.org/acme/widgets.git");

    const result = await sis(["init", "--ci", "all", "--json"]);

    expect(result.exitCode).toBe(1);
    const error = JSON.parse(result.stdout).error;
    expect(error).toMatchObject({ _tag: "UnsupportedCiProvider" });
    expect(error.hint).toContain("GitHub Actions and GitLab CI");
    expect(existsSync(join(root, WORKFLOWS_DIR))).toBe(false);
  });

  test.each([
    [["--ci", "everything"], 'Invalid --ci value "everything"'],
    [["--ci", "all", "--npm"], "--ci cannot be combined with"],
    [["--ci", "all", "--force"], "--ci cannot be combined with"],
    [["--ci", "all", "--default"], "--ci cannot be combined with"],
    [["--dry-run"], "--ci"],
    [["--yes"], "--ci"],
  ])("init %j exits 2 and writes nothing", async (args, message) => {
    await git(root, "remote", "add", "origin", GITHUB_ORIGIN);
    mkdirSync(join(root, ".sisyphus"));
    writeFileSync(join(root, ".sisyphus/config.json"), "{}\n");

    const result = await sis(["init", ...args, "--json"]);

    expect(result.exitCode).toBe(USAGE_EXIT_CODE);
    expect(JSON.parse(result.stdout).error.message).toContain(message);
    expect(existsSync(join(root, WORKFLOWS_DIR))).toBe(false);
    expect(readFileSync(join(root, ".sisyphus/config.json"), "utf8")).toBe("{}\n");
  });
});
