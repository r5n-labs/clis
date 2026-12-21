import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { gitSync, initRepository, runProcess } from "@r5n/cli-core/testing";
import { resolveLedgerPaths } from "../../src/services/release-ledger/storage";

const TEMPLATE_ROOT = join(import.meta.dir, "../../src/ci/templates");
const REPOSITORY_RELEASE_WORKFLOW = join(import.meta.dir, "../../../../.github/workflows/release.yml");
const GITHUB_RELEASE_TEMPLATE = join(TEMPLATE_ROOT, "github/sis-release.yml");
const GITLAB_RELEASE_TEMPLATE = join(TEMPLATE_ROOT, "gitlab/sis-release.yml");
const LEDGER_DIRECTORY = ".git/sisyphus/release";
const RUN_LOCK_PATH = ".git/sisyphus/release-run.lock";
const EXECUTABLE_MODE = 0o755;
const RELEASE_DIR_EXPRESSION = "$" + "{{ env.SIS_RELEASE_DIR }}";
const RUN_ID_EXPRESSION = "$" + "{{ github.run_id }}";
const RUN_ATTEMPT_EXPRESSION = "$" + "{{ github.run_attempt }}";
const REPOSITORY_QUEUE_EXPRESSION =
  "$" +
  "{{ startsWith(github.event.head_commit.message, 'chore(release):') && format('sisyphus-release-{0}', github.ref_name) || format('no-release-{0}', github.run_id) }}";

type WorkflowStep = {
  env?: Record<string, string>;
  id?: string;
  if?: string;
  name?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string | boolean | number>;
};
type GitLabReleaseJob = {
  after_script: string[];
  cache: { key: string; paths: string[]; when: string };
  variables: Record<string, string>;
};

const LEDGER_ARTIFACT = "sisyphus-release-state";
const FIND_STEP_NAME = "Find release state of an earlier attempt";

const githubWorkflows = [
  {
    name: "repository workflow",
    path: REPOSITORY_RELEASE_WORKFLOW,
    restoreAction: "actions/download-artifact@",
    saveAction: "actions/upload-artifact@",
  },
  {
    name: "GitHub template on github.com",
    path: GITHUB_RELEASE_TEMPLATE,
    restoreAction: "actions/download-artifact@",
    saveAction: "actions/upload-artifact@",
  },
  {
    name: "GitHub template on other hosts",
    path: GITHUB_RELEASE_TEMPLATE,
    restoreAction: "actions/cache/restore@",
    saveAction: "actions/cache/save@",
  },
];
const artifactWorkflows = githubWorkflows.filter(({ saveAction }) => saveAction.includes("upload-artifact"));
const GITHUB_COM = "github.server_url == 'https://github.com'";
const OTHER_HOSTS = "github.server_url != 'https://github.com'";

const ledgerStates = [
  { files: ["active.json"], name: "an incomplete release", persisted: true },
  { files: ["history/0123.json"], name: "a completed release", persisted: true },
  { files: ["artifacts/0123/.keep"], name: "a rolled-back release", persisted: false },
  { files: [], name: "no release", persisted: false },
];

const githubLedgerCases = githubWorkflows.flatMap(({ name, path, saveAction }) =>
  ledgerStates.map((state) => ({ ...state, path, saveAction, workflow: name })),
);

type ReleaseWorkflow = {
  concurrency: { group: string; "cancel-in-progress": boolean };
  jobs: { release: { permissions?: Record<string, string>; steps: WorkflowStep[] } };
  permissions?: Record<string, string>;
};

async function readReleaseWorkflow(path: string): Promise<ReleaseWorkflow> {
  return Bun.YAML.parse(await Bun.file(path).text()) as ReleaseWorkflow;
}

async function readReleaseSteps(path: string): Promise<WorkflowStep[]> {
  return (await readReleaseWorkflow(path)).jobs.release.steps;
}

async function readLedgerCacheKeys(path: string): Promise<{ key: string; restorePrefix: string }> {
  const steps = await readReleaseSteps(path);
  const restoreStep = findStep(steps, usesAction("actions/cache/restore@"));
  return { key: String(restoreStep.with?.key ?? ""), restorePrefix: String(restoreStep.with?.["restore-keys"] ?? "") };
}

function findStepIndex(steps: WorkflowStep[], predicate: (step: WorkflowStep) => boolean): number {
  const index = steps.findIndex(predicate);
  expect(index).toBeGreaterThanOrEqual(0);
  return index;
}

function findStep(steps: WorkflowStep[], predicate: (step: WorkflowStep) => boolean): WorkflowStep {
  const step = steps[findStepIndex(steps, predicate)];
  if (!step) throw new Error("Expected a matching workflow step");
  return step;
}

function usesAction(prefix: string): (step: WorkflowStep) => boolean {
  return (step) => step.uses?.startsWith(prefix) === true;
}

function runsScript(fragment: string): (step: WorkflowStep) => boolean {
  return (step) => step.run?.includes(fragment) === true;
}

function stepScript(step: WorkflowStep): string {
  if (!step.run) throw new Error("Expected a run step");
  return step.run;
}

function writeLedgerFiles(root: string, files: string[]): void {
  for (const file of files) {
    const path = join(root, LEDGER_DIRECTORY, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "{}\n");
  }
}

async function runShell(script: string, cwd: string, env: Record<string, string> = {}) {
  const { exitCode, stderr } = await runProcess(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
    cwd,
    env: { ...process.env, ...env },
  });
  return { exitCode, stderr };
}

describe("release workflow templates", () => {
  let root: string;

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "sisyphus-release-template-")));
    initRepository(root);
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  test("GitHub provisions npm 11 and npm authentication", async () => {
    const template = await readFile(GITHUB_RELEASE_TEMPLATE, "utf-8");

    expect(template).toContain("npm@11.21.3");
    expect(template).toContain("NODE_AUTH_TOKEN: $" + "{{ secrets.NPM_TOKEN }}");
    expect(template).toContain("id-token: write");
    expect(template).toContain("sis roll --resume");
    expect(template).toContain("cancel-in-progress: false");
    expect(template).toContain("ref: $" + "{{ github.event.pull_request.merge_commit_sha || github.sha }}");
  });

  test.each(githubWorkflows)(
    "$name restores the release ledger before resuming and saves it after the roll",
    async ({ path, restoreAction, saveAction }) => {
      const steps = await readReleaseSteps(path);
      const checkout = findStepIndex(steps, usesAction("actions/checkout@"));
      const reset = findStepIndex(steps, runsScript("SIS_RELEASE_DIR="));
      const restore = findStepIndex(steps, usesAction(restoreAction));
      const unlock = findStepIndex(steps, runsScript(".write.lock.*.claim"));
      const resume = findStepIndex(steps, runsScript("roll --resume"));
      const save = findStepIndex(steps, usesAction(saveAction));
      expect(reset).toBeGreaterThan(checkout);
      expect(restore).toBeGreaterThan(reset);
      expect(unlock).toBeGreaterThan(restore);
      expect(resume).toBeGreaterThan(unlock);
      expect(save).toBeGreaterThan(resume);

      const restoreStep = findStep(steps, usesAction(restoreAction));
      const saveStep = findStep(steps, usesAction(saveAction));
      expect(restoreStep.with?.path).toBe(RELEASE_DIR_EXPRESSION);
      expect(saveStep.with?.path).toBe(RELEASE_DIR_EXPRESSION);
      expect(await readFile(path, "utf-8")).not.toContain(LEDGER_DIRECTORY);

      const inspectId = saveStep.if?.match(/^always\(\) && .*steps\.([\w-]+)\.outputs\.save == 'true'$/)?.[1];
      expect(findStepIndex(steps, (step) => step.id === inspectId)).toBeGreaterThan(resume);
      expect(findStep(steps, (step) => step.id === inspectId).if).toBe("always()");
    },
  );

  test.each(artifactWorkflows)(
    "$name keeps the ledger as an artifact of the run, because a closed pull request cannot write a cache",
    async ({ path }) => {
      const workflow = await readReleaseWorkflow(path);
      const steps = workflow.jobs.release.steps;
      const download = findStep(steps, usesAction("actions/download-artifact@"));
      const upload = findStep(steps, usesAction("actions/upload-artifact@"));
      const find = findStep(steps, (step) => step.name === FIND_STEP_NAME);
      const permissions = workflow.jobs.release.permissions ?? workflow.permissions;

      expect(download.with?.name).toBe(LEDGER_ARTIFACT);
      expect(download.with?.["run-id"]).toBeUndefined();
      expect(download.with?.["github-token"]).toBeUndefined();
      expect(download.if).toBe(`steps.${find.id}.outputs.found == 'true'`);
      expect(findStepIndex(steps, (step) => step === find)).toBeLessThan(
        findStepIndex(steps, (step) => step === download),
      );
      expect(find.if).toContain("github.run_attempt > 1");
      expect(upload.with).toMatchObject({
        "include-hidden-files": true,
        name: LEDGER_ARTIFACT,
        overwrite: true,
        "retention-days": 30,
      });
      expect(permissions?.actions).toBe("read");
      expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
    },
  );

  test("repository workflow has no cache step and queues only release commits, per branch", async () => {
    const workflow = await readReleaseWorkflow(REPOSITORY_RELEASE_WORKFLOW);

    expect(workflow.jobs.release.steps.some(usesAction("actions/cache"))).toBe(false);
    expect(workflow.concurrency.group).toBe(REPOSITORY_QUEUE_EXPRESSION);
  });

  test("GitHub template uses artifacts on github.com and the cache on every other host", async () => {
    const steps = await readReleaseSteps(GITHUB_RELEASE_TEMPLATE);
    const artifactSteps = steps.filter(
      (step) =>
        step.name === FIND_STEP_NAME ||
        usesAction("actions/download-artifact@")(step) ||
        usesAction("actions/upload-artifact@")(step),
    );
    const cacheSteps = steps.filter(usesAction("actions/cache/"));

    expect(artifactSteps).toHaveLength(3);
    expect(cacheSteps).toHaveLength(2);
    for (const step of artifactSteps.filter(
      (candidate) => candidate.name === FIND_STEP_NAME || candidate.uses?.includes("upload"),
    )) {
      expect(step.if).toContain(GITHUB_COM);
    }
    for (const step of cacheSteps) expect(step.if).toContain(OTHER_HOSTS);
  });

  describe("finding the release state of an earlier attempt", () => {
    const artifact = (name: string, expired: boolean) => ({ expired, id: 1, name });
    const listing = (artifacts: unknown[]) => JSON.stringify({ artifacts, total_count: artifacts.length });

    async function find(response: string, exitCode = 0, path = REPOSITORY_RELEASE_WORKFLOW) {
      const steps = await readReleaseSteps(path);
      const step = findStep(steps, (candidate) => candidate.name === FIND_STEP_NAME);
      const bin = join(root, "bin");
      mkdirSync(bin);
      const calls = join(root, "gh-calls");
      writeFileSync(join(root, "gh-response"), response);
      const shim = join(bin, "gh");
      writeFileSync(shim, `#!/bin/sh\necho "$*" >> '${calls}'\ncat '${join(root, "gh-response")}'\nexit ${exitCode}\n`);
      chmodSync(shim, EXECUTABLE_MODE);
      const githubOutput = join(root, "github-output");
      writeFileSync(githubOutput, "");
      const result = await runShell(stepScript(step), root, {
        GITHUB_OUTPUT: githubOutput,
        GITHUB_REPOSITORY: "owner/repo",
        GITHUB_RUN_ID: "4242",
        PATH: `${bin}:${process.env.PATH ?? ""}`,
      });
      return { calls: readFileSync(calls, "utf-8"), output: readFileSync(githubOutput, "utf-8"), result };
    }

    describe.each(artifactWorkflows)("in the $name", ({ path }) => {
      test("asks for the artifacts of this run and reports a saved ledger", async () => {
        const { calls, output, result } = await find(listing([artifact(LEDGER_ARTIFACT, false)]), 0, path);

        expect(result.exitCode).toBe(0);
        expect(calls).toBe("api repos/owner/repo/actions/runs/4242/artifacts\n");
        expect(output).toBe("found=true\n");
      });

      test.each([
        ["no artifact", listing([])],
        ["an expired ledger", listing([artifact(LEDGER_ARTIFACT, true)])],
        ["only artifacts with other names", listing([artifact("coverage", false)])],
      ])("reports nothing for %s", async (_name, response) => {
        const { output, result } = await find(response, 0, path);

        expect(result.exitCode).toBe(0);
        expect(output).toBe("");
      });

      test("fails instead of starting without a ledger when the artifacts cannot be listed", async () => {
        const { output, result } = await find("", 1, path);

        expect(result.exitCode).not.toBe(0);
        expect(output).toBe("");
      });
    });
  });

  test("GitHub template keeps the release ledger for re-runs of the same workflow run", async () => {
    const workflow = await readReleaseWorkflow(GITHUB_RELEASE_TEMPLATE);
    const { key, restorePrefix } = await readLedgerCacheKeys(GITHUB_RELEASE_TEMPLATE);
    const steps = workflow.jobs.release.steps;
    const saveStep = findStep(steps, usesAction("actions/cache/save@"));

    expect(restorePrefix).toBe(`sisyphus-release-${RUN_ID_EXPRESSION}-`);
    expect(key).toBe(`${restorePrefix}${RUN_ATTEMPT_EXPRESSION}`);
    expect(saveStep.with?.key).toBe(key);
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
  });

  test.each(githubWorkflows)(
    "$name resets the ledger directory that Sisyphus resolves in a linked worktree",
    async ({ path }) => {
      const steps = await readReleaseSteps(path);
      const reset = findStep(steps, runsScript("SIS_RELEASE_DIR="));
      gitSync(root, "commit", "-q", "--allow-empty", "-m", "init");
      const worktree = join(root, "linked");
      gitSync(root, "worktree", "add", "-q", worktree);
      const releaseDirectory = (await resolveLedgerPaths(worktree)).releaseDirectory;
      writeLedgerFiles(root, ["active.json"]);
      mkdirSync(releaseDirectory, { recursive: true });
      writeFileSync(join(releaseDirectory, "active.json"), "{}\n");
      const githubEnv = join(root, "github-env");

      const result = await runShell(stepScript(reset), worktree, { GITHUB_ENV: githubEnv });

      expect(result).toEqual({ exitCode: 0, stderr: "" });
      const exported = readFileSync(githubEnv, "utf-8").trim().replace("SIS_RELEASE_DIR=", "");
      expect(resolve(worktree, exported)).toBe(releaseDirectory);
      expect(existsSync(releaseDirectory)).toBe(false);
      expect(existsSync(join(root, LEDGER_DIRECTORY, "active.json"))).toBe(true);
    },
  );

  test("GitHub template removes a release run lock and push record that a cancelled job left behind", async () => {
    const steps = await readReleaseSteps(GITHUB_RELEASE_TEMPLATE);
    const reset = findStep(steps, runsScript("SIS_RELEASE_DIR="));
    const lockPath = join(root, RUN_LOCK_PATH);
    const leftovers = ["", ".0123.owner", ".0123.claim", ".push", ".42.tmp"].map((suffix) => `${lockPath}${suffix}`);
    const unrelated = join(root, ".git/sisyphus/other.json");
    mkdirSync(dirname(lockPath), { recursive: true });
    for (const path of [...leftovers, unrelated]) writeFileSync(path, "{}\n");

    const result = await runShell(stepScript(reset), root, { GITHUB_ENV: join(root, "github-env") });

    expect(result).toEqual({ exitCode: 0, stderr: "" });
    expect(leftovers.filter((path) => existsSync(path))).toEqual([]);
    expect(existsSync(unrelated)).toBe(true);
  });

  test.each(githubLedgerCases)(
    "$workflow saves the ledger after $name only when it holds state",
    async ({ files, path, persisted, saveAction }) => {
      const steps = await readReleaseSteps(path);
      const inspectId = findStep(steps, usesAction(saveAction)).if?.match(/steps\.([\w-]+)\.outputs/)?.[1];
      const inspect = findStep(steps, (step) => step.id === inspectId);
      writeLedgerFiles(root, files);
      const githubOutput = join(root, "github-output");
      writeFileSync(githubOutput, "");

      const result = await runShell(stepScript(inspect), root, {
        GITHUB_OUTPUT: githubOutput,
        SIS_RELEASE_DIR: LEDGER_DIRECTORY,
      });

      expect(result).toEqual({ exitCode: 0, stderr: "" });
      expect(readFileSync(githubOutput, "utf-8").includes("save=true")).toBe(persisted);
    },
  );

  test("GitLab provisions npm 11 and registry authentication", async () => {
    const template = await readFile(GITLAB_RELEASE_TEMPLATE, "utf-8");

    expect(template).toContain("apk add --no-cache git nodejs npm");
    expect(template).toContain("npm@11.21.3");
    expect(template).toContain('if [ -n "$NPM_TOKEN" ]; then');
    expect(template).toContain("npm config set //registry.npmjs.org/:_authToken");
    expect(template).toContain("NPM_TOKEN is not set");
    expect(template).toContain('"$' + "{CI_SERVER_URL}/$" + '{CI_PROJECT_PATH}.git"');
    expect(template).not.toContain("https://$" + "{CI_SERVER_HOST}");
    expect(template).toContain("rm -f .git/sisyphus/release/.write.lock");
    expect(template).toContain(".git/sisyphus/release/.write.lock.*.claim");
    expect(template).toContain("sis roll --resume");
    expect(template).toContain("resource_group: sisyphus-release");
  });

  test("GitLab caches the release ledger of a fresh clone for retries of the same commit", async () => {
    const { release } = Bun.YAML.parse(await Bun.file(GITLAB_RELEASE_TEMPLATE).text()) as { release: GitLabReleaseJob };

    expect(release.variables.GIT_STRATEGY).toBe("clone");
    expect(release.cache.paths).toEqual([`${LEDGER_DIRECTORY}/`]);
    expect(release.cache.when).toBe("always");
    expect(release.cache.key).toContain("$CI_COMMIT_SHA");
  });

  test.each(ledgerStates)(
    "GitLab uploads the ledger after $name only when it holds state",
    async ({ files, persisted }) => {
      const { release } = Bun.YAML.parse(await Bun.file(GITLAB_RELEASE_TEMPLATE).text()) as {
        release: GitLabReleaseJob;
      };
      writeLedgerFiles(root, files);
      mkdirSync(join(root, LEDGER_DIRECTORY), { recursive: true });

      const result = await runShell(release.after_script.join("\n"), root);

      expect(result).toEqual({ exitCode: 0, stderr: "" });
      expect(existsSync(join(root, LEDGER_DIRECTORY))).toBe(persisted);
    },
  );

  test("repository release workflow keeps the push remote credential-free", async () => {
    const workflow = await readFile(REPOSITORY_RELEASE_WORKFLOW, "utf-8");

    expect(workflow).toContain("token: $" + "{{ secrets.GITHUB_TOKEN }}");
    expect(workflow).not.toContain("x-access-token");
    expect(workflow).not.toContain("git remote set-url");
  });
});
