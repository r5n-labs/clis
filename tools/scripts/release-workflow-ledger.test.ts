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
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { initCommittedRepository, runProcess } from "./test-support";

type WorkflowStep = {
  id?: string;
  if?: string;
  name?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string | boolean | number>;
};
type ReleaseWorkflow = {
  concurrency: { group: string; "cancel-in-progress": boolean };
  jobs: { release: { steps: WorkflowStep[] } };
  permissions: Record<string, string>;
};

const RELEASE_WORKFLOW = join(import.meta.dir, "../../.github/workflows/release.yml");
const EXECUTABLE_MODE = 0o755;
const LEDGER_DIRECTORY = ".git/sisyphus/release";
const LEDGER_ARTIFACT = "sisyphus-release-state";
const ARTIFACT_RETENTION_DAYS = 30;
const FIND_STEP = "Find release state of an earlier attempt";
const RESTORE_STEP = "Restore release state";
const SAVE_STEP = "Save release state";
const expression = (body: string) => `\${{ ${body} }}`;
const RELEASE_DIRECTORY = expression("env.SIS_RELEASE_DIR");
const QUEUE = expression(
  "startsWith(github.event.head_commit.message, 'chore(release):') && format('sisyphus-release-{0}', github.ref_name) || format('no-release-{0}', github.run_id)",
);

const text = readFileSync(RELEASE_WORKFLOW, "utf8");
const workflow = Bun.YAML.parse(text) as ReleaseWorkflow;
const steps = workflow.jobs.release.steps;

function stepIndex(description: string, matches: (step: WorkflowStep) => boolean): number {
  const index = steps.findIndex(matches);
  if (index < 0) throw new Error(`The release job has no step ${description}`);
  return index;
}

function stepAt(index: number): WorkflowStep {
  const step = steps[index];
  if (!step) throw new Error(`The release job has no step ${index}`);
  return step;
}

const named = (name: string) => stepIndex(`named "${name}"`, (step) => step.name === name);
const running = (part: string) => stepIndex(`that runs "${part}"`, (step) => step.run?.includes(part) === true);
const checkout = stepIndex("that checks out", (step) => step.uses?.startsWith("actions/checkout@") === true);
const reset = running("SIS_RELEASE_DIR=");
const inspect = stepIndex("with the id release-state", (step) => step.id === "release-state");

describe("the release ledger of the repository's release workflow", () => {
  let root: string;

  beforeEach(async () => {
    root = realpathSync(mkdtempSync(join(tmpdir(), "r5n-release-ledger-")));
    writeFileSync(join(root, "README.md"), "fixture\n");
    await initCommittedRepository(root);
  });

  afterEach(() => {
    rmSync(root, { force: true, recursive: true });
  });

  async function runStep(index: number, cwd: string, env: Record<string, string>) {
    const script = stepAt(index).run ?? "";
    const { exitCode, stderr } = await runProcess(["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c", script], {
      cwd,
      env: { ...process.env, ...env },
    });
    return { exitCode, stderr };
  }

  function writeLedgerFile(directory: string, file: string): void {
    const path = join(directory, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, "{}\n");
  }

  test("is restored before the release resumes and saved after it", () => {
    const order = [
      checkout,
      reset,
      named(FIND_STEP),
      named(RESTORE_STEP),
      running(".write.lock.*.claim"),
      running("roll --resume"),
      inspect,
      named(SAVE_STEP),
    ];

    expect(order).toEqual(order.toSorted((left, right) => left - right));
    expect(new Set(order).size).toBe(order.length);
    expect(text).not.toContain(LEDGER_DIRECTORY);
    expect(stepAt(inspect).if).toBe("always()");
    expect(stepAt(named(SAVE_STEP)).if).toBe("always() && steps.release-state.outputs.save == 'true'");
  });

  test("is an artifact of the run that only a later attempt downloads", () => {
    const find = stepAt(named(FIND_STEP));
    const restore = stepAt(named(RESTORE_STEP));

    expect(find.if).toBe("github.run_attempt > 1");
    expect(restore.if).toBe(`steps.${find.id}.outputs.found == 'true'`);
    expect(restore.with).toEqual({ name: LEDGER_ARTIFACT, path: RELEASE_DIRECTORY });
    expect(stepAt(named(SAVE_STEP)).with).toEqual({
      "include-hidden-files": true,
      name: LEDGER_ARTIFACT,
      overwrite: true,
      path: RELEASE_DIRECTORY,
      "retention-days": ARTIFACT_RETENTION_DAYS,
    });
    expect(workflow.permissions.actions).toBe("read");
  });

  test("belongs to one release at a time, and only release commits queue", () => {
    expect(workflow.concurrency).toEqual({ "cancel-in-progress": false, group: QUEUE });
  });

  describe("when an earlier attempt may have saved it", () => {
    const artifact = (name: string, expired: boolean) => ({ expired, id: 1, name });
    const listing = (artifacts: unknown[]) => JSON.stringify({ artifacts, total_count: artifacts.length });

    async function find(response: string, ghExitCode = 0) {
      const bin = join(root, "bin");
      const calls = join(root, "gh-calls");
      const output = join(root, "github-output");
      mkdirSync(bin);
      writeFileSync(join(root, "gh-response"), response);
      writeFileSync(output, "");
      const gh = join(bin, "gh");
      writeFileSync(gh, `#!/bin/sh\necho "$*" >> '${calls}'\ncat '${join(root, "gh-response")}'\nexit ${ghExitCode}\n`);
      chmodSync(gh, EXECUTABLE_MODE);
      const { exitCode } = await runStep(named(FIND_STEP), root, {
        GITHUB_OUTPUT: output,
        GITHUB_REPOSITORY: "owner/repo",
        GITHUB_RUN_ID: "4242",
        PATH: `${bin}:${process.env.PATH ?? ""}`,
      });
      return { calls: readFileSync(calls, "utf8"), exitCode, output: readFileSync(output, "utf8") };
    }

    test.each([
      ["a saved ledger", [artifact(LEDGER_ARTIFACT, false)], "found=true\n"],
      ["no artifact", [], ""],
      ["an expired ledger", [artifact(LEDGER_ARTIFACT, true)], ""],
      ["only artifacts with other names", [artifact("coverage", false)], ""],
    ])("the artifacts of this run hold %s", async (_name, artifacts, output) => {
      expect(await find(listing(artifacts))).toEqual({
        calls: "api repos/owner/repo/actions/runs/4242/artifacts\n",
        exitCode: 0,
        output,
      });
    });

    test("the job fails instead of starting without a ledger when the artifacts cannot be listed", async () => {
      const { exitCode, output } = await find("", 1);

      expect(exitCode).not.toBe(0);
      expect(output).toBe("");
    });
  });

  test("is reset in the directory that git resolves for a linked worktree", async () => {
    const worktree = join(root, "linked");
    await Bun.$`git worktree add -q ${worktree}`.cwd(root).quiet();
    const { stdout } = await runProcess(["git", "rev-parse", "--git-path", "sisyphus/release"], { cwd: worktree });
    const directory = resolve(worktree, stdout.trim());
    writeLedgerFile(directory, "active.json");
    writeLedgerFile(join(root, LEDGER_DIRECTORY), "active.json");
    const githubEnv = join(root, "github-env");

    expect(await runStep(reset, worktree, { GITHUB_ENV: githubEnv })).toEqual({ exitCode: 0, stderr: "" });

    const exported = readFileSync(githubEnv, "utf8").trim().replace("SIS_RELEASE_DIR=", "");
    expect(resolve(worktree, exported)).toBe(directory);
    expect(existsSync(directory)).toBe(false);
    expect(existsSync(join(root, LEDGER_DIRECTORY, "active.json"))).toBe(true);
  });

  test.each([
    ["an incomplete release", ["active.json"], "save=true\n"],
    ["a completed release", ["history/0123.json"], "save=true\n"],
    ["a rolled-back release", ["artifacts/0123/.keep"], ""],
    ["no release", [], ""],
  ])("is saved after %s only when it holds state", async (_name, files, output) => {
    for (const file of files) writeLedgerFile(join(root, LEDGER_DIRECTORY), file);
    const githubOutput = join(root, "github-output");
    writeFileSync(githubOutput, "");

    const result = await runStep(inspect, root, { GITHUB_OUTPUT: githubOutput, SIS_RELEASE_DIR: LEDGER_DIRECTORY });

    expect(result).toEqual({ exitCode: 0, stderr: "" });
    expect(readFileSync(githubOutput, "utf8")).toBe(output);
  });

  test("is pushed through a remote without credentials in its address", () => {
    expect(stepAt(checkout).with?.token).toBe(expression("secrets.GITHUB_TOKEN"));
    expect(text).not.toContain("x-access-token");
    expect(text).not.toContain("git remote set-url");
  });
});
