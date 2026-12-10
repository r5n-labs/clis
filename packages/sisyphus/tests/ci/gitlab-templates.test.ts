import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runProcess } from "@r5n/cli-core/testing";

type GitLabJob = { before_script: string[]; resource_group?: string; script: string[] };
const TEMPLATE_PATH = join(import.meta.dir, "../../src/ci/templates/gitlab/sis-create-stone.yml");
const jobs = Bun.YAML.parse(await Bun.file(TEMPLATE_PATH).text()) as Record<string, GitLabJob>;
const PROJECT_PATH = "group/subgroup/project";
const EXECUTABLE_MODE = 0o755;
let root: string;

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "gitlab-template-"));
  await Bun.$`git init -q -b main`.cwd(root).quiet();
  await Bun.$`git remote add origin https://gitlab-ci-token:fake-job-token@gitlab.example/group/subgroup/project.git`
    .cwd(root)
    .quiet();
});

afterEach(() => {
  rmSync(root, { force: true, recursive: true });
});

function runScript(script: string, env: Record<string, string> = {}) {
  return runProcess(["bash", "-eu", "-c", script], {
    cwd: root,
    env: { ...process.env, CI_PROJECT_PATH: PROJECT_PATH, CI_SERVER_URL: "https://gitlab.example", ...env },
  });
}

describe("GitLab create-stone workflow", () => {
  test.each(["handle-merge", "handle-push"])("configures origin credentials for %s release-PR pushes", async (job) => {
    const setup = jobs[job]?.before_script.find((script) => script.includes("git remote set-url"));
    expect(setup).toBeDefined();
    const result = await runScript(
      `${setup}\ngit remote get-url origin\nprintf 'protocol=https\\nhost=gitlab.example\\n\\n' | git credential fill`,
      { GITLAB_TOKEN: "fake-api-token", SIS_PUSH_TOKEN: "fake-push-token" },
    );

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(`https://gitlab.example/${PROJECT_PATH}.git`);
    expect(result.stdout).toContain("password=fake-push-token");
    expect(result.stdout).not.toContain("fake-job-token");
  });

  test("selects the merge footer's MR rather than another MR mentioned in the description", async () => {
    const script = jobs["handle-merge"]?.script[0];
    if (!script) throw new Error("Expected a merge-request detection script");
    const result = await runScript(script, {
      CI_COMMIT_DESCRIPTION: `Related to !12\n\nSee merge request ${PROJECT_PATH}!34\n`,
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Detected MR !34");
    expect(result.stdout).not.toContain("Detected MR !12");
  });

  test("skips a description without this project's merge footer", async () => {
    const script = jobs["handle-merge"]?.script[0];
    if (!script) throw new Error("Expected a merge-request detection script");
    const result = await runScript(script, {
      CI_COMMIT_DESCRIPTION: "Related to !12\nSee merge request other/repo!34",
    });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("No MR IID found");
  });
});

describe("GitLab create-stone status handling", () => {
  const stoneScript = jobs["handle-merge"]?.script.find((script) => script.includes("sis version --from-pr"));

  async function prepareRepository(sisOutput: string, sisExitCode: number) {
    const remote = mkdtempSync(join(tmpdir(), "gitlab-template-remote-"));
    await Bun.$`git init -q --bare ${remote}`.quiet();
    await Bun.$`git remote set-url origin ${remote}`.cwd(root).quiet();
    await Bun.$`git -c user.name=Fixture -c user.email=fixture@example.com commit -q --allow-empty -m initial`
      .cwd(root)
      .quiet();
    await Bun.$`git push -q origin HEAD:main`.cwd(root).quiet();
    const bin = join(root, ".bin");
    mkdirSync(bin);
    writeFileSync(
      join(bin, "sis"),
      `#!/bin/sh\necho "$*" >> "${join(root, ".bin/calls")}"\nif [ "$1 $2" = "version --from-pr" ]; then mkdir -p .sisyphus && echo '{}' > .sisyphus/stone.json; printf '%s\\n' '${sisOutput}'; exit ${sisExitCode}; fi\n`,
    );
    chmodSync(join(bin, "sis"), EXECUTABLE_MODE);
    writeFileSync(join(root, ".gitignore"), ".bin/\n");
    return {
      calls: () => readFileSync(join(root, ".bin/calls"), "utf8").trim().split("\n"),
      env: {
        CI_DEFAULT_BRANCH: "main",
        CI_PROJECT_URL: "https://gitlab.example/group/subgroup/project",
        GIT_AUTHOR_EMAIL: "bot@example.com",
        GIT_AUTHOR_NAME: "Bot",
        GIT_COMMITTER_EMAIL: "bot@example.com",
        GIT_COMMITTER_NAME: "Bot",
        MR_IID: "7",
        PATH: `${bin}:${dirname(process.execPath)}:${process.env.PATH}`,
      },
      remote,
    };
  }

  test("a skipped MR whose title mentions Skipping: neither commits nor opens a release MR", async () => {
    if (!stoneScript) throw new Error("Expected a stone creation script");
    const repo = await prepareRepository('{"status":"skipped","pr":{"title":"Skipping: nothing"}}', 0);

    const result = await runScript(stoneScript, repo.env);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain("Stone status: skipped");
    expect(repo.calls()).toEqual([expect.stringMatching(/^version --from-pr --url /)]);
    expect(await Bun.$`git ls-remote ${repo.remote} main`.text()).toContain(
      (await Bun.$`git rev-parse HEAD`.cwd(root).text()).trim(),
    );
    rmSync(repo.remote, { force: true, recursive: true });
  });

  test("a failing sis version --from-pr fails the job", async () => {
    if (!stoneScript) throw new Error("Expected a stone creation script");
    const repo = await prepareRepository('{"error":{"message":"boom"}}', 1);

    const result = await runScript(stoneScript, repo.env);

    expect(result.exitCode).toBe(1);
    expect(repo.calls()).toHaveLength(1);
    rmSync(repo.remote, { force: true, recursive: true });
  });

  test("a created stone is committed to the default branch before the release MR", async () => {
    if (!stoneScript) throw new Error("Expected a stone creation script");
    const repo = await prepareRepository('{"status":"created","stoneId":"0001-aaaaaaaa"}', 0);

    const result = await runScript(stoneScript, repo.env);

    expect(result.exitCode).toBe(0);
    expect(repo.calls()).toEqual([expect.stringMatching(/^version --from-pr --url /), "roll --pr"]);
    expect((await Bun.$`git --git-dir ${repo.remote} log -1 --format=%s main`.text()).trim()).toBe(
      "chore: add stone from MR !7",
    );
    rmSync(repo.remote, { force: true, recursive: true });
  });

  test("a created stone is rebased onto a default branch that moved after the pipeline started", async () => {
    if (!stoneScript) throw new Error("Expected a stone creation script");
    const repo = await prepareRepository('{"status":"created","stoneId":"0002-bbbbbbbb"}', 0);
    const other = mkdtempSync(join(tmpdir(), "gitlab-template-other-"));
    await Bun.$`git clone -q --branch main ${repo.remote} ${other}`.quiet();
    await Bun.$`git -c user.name=Other -c user.email=other@example.com commit -q --allow-empty -m "chore: add stone from MR !6"`
      .cwd(other)
      .quiet();
    await Bun.$`git push -q origin HEAD:main`.cwd(other).quiet();

    const result = await runScript(stoneScript, repo.env);

    expect(result.exitCode).toBe(0);
    expect(repo.calls()).toEqual([expect.stringMatching(/^version --from-pr --url /), "roll --pr"]);
    expect((await Bun.$`git --git-dir ${repo.remote} log -2 --format=%s main`.text()).trim()).toBe(
      "chore: add stone from MR !7\nchore: add stone from MR !6",
    );
    rmSync(other, { force: true, recursive: true });
    rmSync(repo.remote, { force: true, recursive: true });
  });
});

describe("GitLab create-stone commands", () => {
  test("handle-push updates the release merge request with roll --pr", () => {
    expect(jobs["handle-push"]?.script.at(-1)).toBe("sis roll --pr");
  });
});

describe("GitLab create-stone serialisation", () => {
  test("stone and release MR jobs queue on one resource group instead of racing", () => {
    const group = jobs["handle-merge"]?.resource_group;

    expect(group).toBeString();
    expect(jobs["handle-push"]?.resource_group).toBe(group);
  });
});
