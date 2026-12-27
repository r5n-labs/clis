import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MINIMUM_BUN_VERSION } from "../builder";
import { runProcess } from "./test-support";
import {
  BASE_REPOSITORY,
  EXECUTABLE_MODE,
  EXPRESSION_OPENING,
  expression,
  findStep,
  PULL_REQUEST_OR_DISPATCH_CONDITION,
  REPOSITORY_ROOT,
  readYaml,
  SETUP_ACTION,
  STEP_SHELL,
  shellOf,
  type Workflow,
  type WorkflowStep,
} from "./workflow-steps";

type SetupAction = { runs: { steps: WorkflowStep[] } };

const TEST_SETUP = join(REPOSITORY_ROOT, "test-setup.ts");
const SMOKE_TESTED_CLIS = ["ariadne"];
const FILE_SIZE_COMMAND = "bun run lint:size";
const BINARY_UNITS = ["atlas", "sisyphus", "hydra", "argus", "ariadne"];
const OVER_BUDGET = "is 9 bytes, over the 8-byte budget";
const readText = (path: string) => readFileSync(path, "utf8");
const releaseWorkflow = readYaml(".github/workflows/release.yml") as Workflow;
const releasePrWorkflow = readYaml(".github/workflows/release-pr.yml") as Workflow;
const ciWorkflow = readYaml(".github/workflows/ci.yml") as Workflow;
const releaseSteps = releaseWorkflow.jobs.release?.steps ?? [];
const setupAction = Bun.YAML.parse(
  readFileSync(join(REPOSITORY_ROOT, "tools/github/setup/action.yml"), "utf8"),
) as SetupAction;
const REQUIRED_CHECKS = ["Build", "Lint", "Type Check", "Test", "Integration Tests", "Release Check", "Ariadne Verify"];
const CI_TRIGGERS = { pull_request: null, push: { branches: ["main", "develop"] }, workflow_dispatch: null };
const RELEASE_PR_STEP = "Create or update the release PR";
const DISPATCH_STEP = "Run CI on the release PR's head commit";
const DISPATCH_CONDITION =
  "needs.release-pr.outputs.status == 'created' || needs.release-pr.outputs.status == 'updated'";
const SISYPHUS_RELEASE_BRANCH =
  /^pub const RELEASE_BRANCH: str = "([^"]+)"$/m.exec(
    readFileSync(join(REPOSITORY_ROOT, "sisyphus/src/commands/roll/pr_body.blood"), "utf8"),
  )?.[1] ?? "";
const RELEASE_SOURCE_JOB = "release-source";
const RELEASE_CONDITION = "startsWith(github.event.head_commit.message, 'chore(release):')";
const RELEASE_SOURCE_STEP = "Check the release source";
const RELEASE_SOURCE_COMMAND = "bun sis roll --publish-only --dry-run --tags --no-npm --json";
const RELEASE_SOURCE_ERROR = "::error title=Release source::";
const UNPUBLISHABLE_WARNING = "::warning title=Unpublishable release::";
const CARRIED_COMMIT = "1234567890abcdef1234567890abcdef12345678";
const STALE_SOURCE_ERROR = {
  _tag: "ReleaseSourceChanged",
  hint: "The base branch moved after the release PR was cut",
  message: "Current checkout does not match the prepared release source",
};
const RELEASE_PR_REPORT = {
  packages: [{ name: "@scope/a", newVersion: "1.2.4", version: "1.2.3" }],
  pr: { number: 7, url: "https://example.invalid/pull/7" },
  status: "created",
  stones: ["0001-abcdef12"],
};
const releaseSourceJob = releaseWorkflow.jobs[RELEASE_SOURCE_JOB];
const releaseSourceSteps = releaseSourceJob?.steps ?? [];
let fixture: string;
let bin: string;

beforeEach(async () => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-workflows-"));
  bin = join(fixture, "bin");
  mkdirSync(bin);
  await Bun.$`git init -q -b main`.cwd(fixture).quiet();
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

async function runShell(script: string, extraEnv: Record<string, string> = {}) {
  return await runProcess([...STEP_SHELL, script], {
    cwd: fixture,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ...extraEnv },
  });
}

async function runWithReportingBun(script: string, report: string, exitCode: number) {
  const calls = join(fixture, "bun-calls");
  const runnerTemp = join(fixture, "runner-temp");
  const summary = join(fixture, "step-summary.md");
  const output = join(fixture, "step-output");
  mkdirSync(runnerTemp, { recursive: true });
  writeFileSync(calls, "");
  writeFileSync(summary, "");
  writeFileSync(output, "");
  writeFileSync(
    join(bin, "bun"),
    [
      "#!/bin/sh",
      'printf "%s\\n" "$*" >> "$BUN_CALLS"',
      'printf "%s\\n" "$BUN_REPORT"',
      'exit "$BUN_EXIT_CODE"',
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "bun"), EXECUTABLE_MODE);
  const result = await runShell(script, {
    BUN_CALLS: calls,
    BUN_EXIT_CODE: String(exitCode),
    BUN_REPORT: report,
    GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: summary,
    RUNNER_TEMP: runnerTemp,
  });
  return { ...result, calls: readText(calls), output: readText(output), summary: readText(summary) };
}

function stepScript(steps: WorkflowStep[], name: string): string {
  const run = findStep(steps, name)?.run;
  if (run === undefined) throw new Error(`Missing step '${name}'`);
  return run;
}

describe("repository release workflow", () => {
  test("publishes only a release commit that lands on develop, and cannot be started by hand", () => {
    expect(releaseWorkflow.on).toEqual({ push: { branches: ["develop"] } });
    expect(releaseSourceJob?.if).toBe(RELEASE_CONDITION);
    expect(releaseWorkflow.jobs.release?.if).toContain(`&& ${RELEASE_CONDITION} &&`);
  });

  test("runs in the release environment, which is where the publishing rules are attached", () => {
    expect(releaseWorkflow.jobs.release?.environment).toBe("release");
  });

  test("checks out the pushed release commit so that tags bind to the reviewed release", () => {
    const checkout = releaseSteps.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(checkout?.with?.ref).toBe("$" + "{{ github.sha }}");
  });

  test("publishes the prepared release or resumes an unfinished one, and never pushes a branch", () => {
    const run = findStep(releaseSteps, "Publish the prepared release")?.run ?? "";
    expect(run).toContain('if [ -f "$SIS_RELEASE_DIR/active.json" ]; then');
    expect(run).toContain("bun sis roll --resume --json");
    expect(run).toContain("bun sis roll --publish-only --json --yes");
    expect(run).not.toContain("--push");
  });
});

describe("repository release PR workflow", () => {
  const steps = releasePrWorkflow.jobs["release-pr"]?.steps ?? [];
  const dispatchJob = releasePrWorkflow.jobs["dispatch-ci"];

  test("prepares the release PR on every push to develop, release commits included, and on demand", () => {
    expect(releasePrWorkflow.on).toEqual({ push: { branches: ["develop"] }, workflow_dispatch: null });
    expect(releasePrWorkflow.jobs["release-pr"]).toBeDefined();
    expect(releasePrWorkflow.jobs["release-pr"]).not.toHaveProperty("if");
    expect(releasePrWorkflow.concurrency).toEqual({
      "cancel-in-progress": true,
      group: `sisyphus-release-pr-${expression("github.ref_name")}`,
    });
    expect(releasePrWorkflow.permissions).toEqual({ contents: "read" });
    expect(releasePrWorkflow.jobs["release-pr"]?.permissions).toEqual({ contents: "write", "pull-requests": "write" });
    expect(dispatchJob?.permissions).toEqual({ actions: "write", contents: "read" });
  });

  test("hands the roll's status to the dispatch job as the step's and the job's output", async () => {
    expect(findStep(steps, RELEASE_PR_STEP)?.id).toBe("release-pr");
    expect(releasePrWorkflow.jobs["release-pr"]?.outputs).toEqual({
      status: expression("steps.release-pr.outputs.status"),
    });
    for (const status of ["created", "updated", "skipped"]) {
      const result = await runWithReportingBun(stepScript(steps, RELEASE_PR_STEP), JSON.stringify({ status }), 0);
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.output).toBe(`status=${status}\n`);
    }
  });

  test("dispatches CI on the release branch from a job of its own that runs no checkout or install", async () => {
    expect(steps.at(-1)?.name).toBe(RELEASE_PR_STEP);
    expect(dispatchJob?.needs).toBe("release-pr");
    expect(dispatchJob?.if).toBe(DISPATCH_CONDITION);
    expect(dispatchJob?.steps.map((step) => step.uses ?? step.name)).toEqual([DISPATCH_STEP]);
    const dispatch = findStep(dispatchJob?.steps ?? [], DISPATCH_STEP);
    expect(SISYPHUS_RELEASE_BRANCH).toBe("sisyphus/release");
    expect(dispatch?.env?.GH_TOKEN).toBe(expression("secrets.GITHUB_TOKEN"));
    expect(dispatch?.env?.RELEASE_BRANCH).toBe(SISYPHUS_RELEASE_BRANCH);
    const calls = join(fixture, "gh-calls");
    writeFileSync(calls, "");
    writeFileSync(join(bin, "gh"), '#!/bin/sh\nprintf "%s|%s\\n" "$GH_TOKEN" "$*" >> "$GH_CALLS"\n');
    chmodSync(join(bin, "gh"), EXECUTABLE_MODE);
    const result = await runShell(stepScript(dispatchJob?.steps ?? [], DISPATCH_STEP), {
      ...dispatch?.env,
      GH_CALLS: calls,
      GH_TOKEN: "workflow-token",
      GITHUB_REPOSITORY: BASE_REPOSITORY,
    });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(readFileSync(calls, "utf8")).toBe(
      `workflow-token|workflow run ci.yml --repo ${BASE_REPOSITORY} --ref ${SISYPHUS_RELEASE_BRANCH}\n`,
    );
  });

  test("warns in the log and the job summary when the release PR carries an unpublishable release", async () => {
    const run = stepScript(steps, RELEASE_PR_STEP);
    const carried = {
      ...RELEASE_PR_REPORT,
      carried: {
        commit: CARRIED_COMMIT,
        packages: [
          { name: "@scope/a", version: "1.2.3" },
          { name: "b", version: "0.4.0" },
        ],
        reason: "ReleaseSourceChanged",
        timestamp: "2026-12-21T01-52-33-279Z",
      },
    };
    const line = `${CARRIED_COMMIT.slice(0, 7)} merged @scope/a@1.2.3, b@0.4.0 after develop moved past its cut; this release PR carries its stones`;

    const warned = await runWithReportingBun(run, JSON.stringify(carried), 0);

    expect(warned.exitCode, warned.stderr).toBe(0);
    expect(warned.calls).toBe("sis roll --pr --json\n");
    expect(warned.stdout.split("\n")).toContain(`${UNPUBLISHABLE_WARNING}${line}`);
    expect(warned.summary.split("\n")).toContain(line);

    const quiet = await runWithReportingBun(run, JSON.stringify(RELEASE_PR_REPORT), 0);

    expect(quiet.exitCode, quiet.stderr).toBe(0);
    expect(quiet.stdout).not.toContain("::warning");
    expect(quiet.summary).toContain("## Release PR: created");
    expect(quiet.summary).not.toContain("carries its stones");
  });

  test("checks out the full history that the commit analysis needs", () => {
    const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(String(checkout?.with?.["fetch-depth"])).toBe("0");
  });
});

describe("repository release source check", () => {
  test("checks the pushed release commit in a job without the release environment, before the publishing job", () => {
    const releaseCheckout = releaseSteps.find((step) => step.uses?.startsWith("actions/checkout@"));
    const checkout = releaseSourceSteps.find((step) => step.uses?.startsWith("actions/checkout@"));
    const timeout = releaseSourceJob?.["timeout-minutes"];

    expect(releaseSourceJob?.name).toBe("Release source");
    expect(releaseSourceJob?.["runs-on"]).toBe("ubuntu-latest");
    expect(Number.isInteger(timeout) && Number(timeout) > 0).toBe(true);
    expect(releaseSourceJob).not.toHaveProperty("environment");
    expect(releaseSourceJob?.permissions).toEqual({ contents: "read" });
    expect(releaseSourceJob?.if).toBe(RELEASE_CONDITION);
    expect(checkout?.uses).toBe(releaseCheckout?.uses);
    expect(checkout?.with?.ref).toBe(expression("github.sha"));
    expect(String(checkout?.with?.["fetch-depth"])).toBe("0");
    expect(String(checkout?.with?.["persist-credentials"])).toBe("false");
    expect(findStep(releaseSourceSteps, "Checkout submodules")).toEqual(findStep(releaseSteps, "Checkout submodules"));
    expect(releaseSourceSteps.some((step) => step.uses === SETUP_ACTION)).toBe(true);
    expect(stepScript(releaseSourceSteps, RELEASE_SOURCE_STEP)).toContain(RELEASE_SOURCE_COMMAND);
    expect(stepScript(releaseSourceSteps, RELEASE_SOURCE_STEP)).not.toContain(EXPRESSION_OPENING);
    expect([releaseWorkflow.jobs.release?.needs ?? []].flat()).toContain(RELEASE_SOURCE_JOB);
  });

  test.each([
    { blockers: undefined, exitCode: 0, status: "planned" },
    { blockers: [{ message: "Release tag already exists" }], exitCode: 1, status: "blocked" },
  ])("passes a source that publish-only would accept ($status)", async ({ blockers, exitCode, status }) => {
    const result = await runWithReportingBun(
      stepScript(releaseSourceSteps, RELEASE_SOURCE_STEP),
      JSON.stringify({ blockers, mode: "publish-only", status }),
      exitCode,
    );

    expect(result.exitCode, result.stderr).toBe(0);
    expect(result.calls).toBe(`${RELEASE_SOURCE_COMMAND.replace(/^bun /, "")}\n`);
    expect(result.stdout).not.toContain(RELEASE_SOURCE_ERROR);
  });

  test.each([
    {
      error: `${STALE_SOURCE_ERROR._tag} - ${STALE_SOURCE_ERROR.message} - ${STALE_SOURCE_ERROR.hint}`,
      name: "a failed release report",
      report: JSON.stringify({ error: STALE_SOURCE_ERROR, mode: "publish-only", status: "failed" }),
    },
    {
      error: `${STALE_SOURCE_ERROR._tag} - ${STALE_SOURCE_ERROR.message} - ${STALE_SOURCE_ERROR.hint}`,
      name: "core's failure document",
      report: JSON.stringify({ error: { ...STALE_SOURCE_ERROR, causes: [], exitCode: 1 } }),
    },
    {
      error: "The publish-only check exited with 1 and wrote no typed error; see the report above",
      name: "output that is not JSON",
      report: "Segmentation fault",
    },
  ])("fails with an error annotation on $name", async ({ error, report }) => {
    const result = await runWithReportingBun(stepScript(releaseSourceSteps, RELEASE_SOURCE_STEP), report, 1);

    expect(result.exitCode).not.toBe(0);
    const annotations = result.stdout.split("\n").filter((line) => line.startsWith(RELEASE_SOURCE_ERROR));
    expect(annotations).toEqual([`${RELEASE_SOURCE_ERROR}${error}`]);
  });
});

describe("repository release workflow safeguards", () => {
  test("lints and tests before rolling, under the same condition as the roll", () => {
    const rollIndex = releaseSteps.findIndex((step) => step.name === "Publish the prepared release");
    const rollCondition = releaseSteps[rollIndex]?.if;
    for (const command of ["bun biome check", "bun run test"]) {
      const gateIndex = releaseSteps.findIndex((step) => step.run === command);
      expect(gateIndex, command).toBeGreaterThanOrEqual(0);
      expect(gateIndex, command).toBeLessThan(rollIndex);
      expect(releaseSteps[gateIndex]?.if, command).toBe(rollCondition);
    }
  });

  test("keeps the job's OIDC credentials out of the tests and the commands they run", async () => {
    const child = join(fixture, "identity.test.ts");
    writeFileSync(
      child,
      `import { expect, test } from "bun:test";
test("identity", async () => {
  const { exitCode } = await Bun.$\`printenv ACTIONS_ID_TOKEN_REQUEST_URL ACTIONS_ID_TOKEN_REQUEST_TOKEN\`.nothrow().quiet();
  expect(exitCode).not.toBe(0);
  expect(Object.keys(process.env).filter((name) => name.startsWith("ACTIONS_ID_TOKEN"))).toEqual([]);
});
`,
    );
    const result = Bun.spawnSync([process.execPath, "test", "--preload", TEST_SETUP, child], {
      cwd: fixture,
      env: {
        ...process.env,
        ACTIONS_ID_TOKEN_REQUEST_TOKEN: "synthetic",
        ACTIONS_ID_TOKEN_REQUEST_URL: "http://127.0.0.1:9/token",
      },
      stderr: "pipe",
    });
    expect(result.stderr.toString()).toContain("1 pass");
    expect(result.exitCode).toBe(0);
  });

  test("queues releases per branch, leaves other pushes out of that queue, and keeps the ledger as an artifact", () => {
    expect(releaseWorkflow.concurrency.group).toContain("format('sisyphus-release-{0}', github.ref_name)");
    expect(releaseWorkflow.concurrency.group).toContain("format('no-release-{0}', github.run_id)");
    expect(releaseSteps.some((step) => step.uses?.startsWith("actions/cache"))).toBe(false);
    const restore = findStep(releaseSteps, "Restore release state");
    const save = findStep(releaseSteps, "Save release state");
    expect(restore?.uses?.startsWith("actions/download-artifact@")).toBe(true);
    expect(save?.uses?.startsWith("actions/upload-artifact@")).toBe(true);
    expect(restore?.with?.name).toBe(save?.with?.name);
  });

  test.each([
    [".github/workflows/ci.yml", ciWorkflow],
    [".github/workflows/release.yml", releaseWorkflow],
    [".github/workflows/release-pr.yml", releasePrWorkflow],
  ])("%s installs a Bun that satisfies the builder floor and packageManager range", (_path, workflow) => {
    const { packageManager } = JSON.parse(readFileSync(join(REPOSITORY_ROOT, "package.json"), "utf8"));
    expect(Bun.semver.satisfies(workflow.env.BUN_VERSION, `>=${MINIMUM_BUN_VERSION}`)).toBe(true);
    expect(Bun.semver.satisfies(workflow.env.BUN_VERSION, packageManager.replace(/^bun@/, ""))).toBe(true);
  });

  test("updates the Bun lockfile with dependency bumps", () => {
    const dependabot = readYaml(".github/dependabot.yml") as { updates: { "package-ecosystem": string }[] };
    expect(dependabot.updates.map((update) => update["package-ecosystem"])).toContain("bun");
    expect(dependabot.updates.map((update) => update["package-ecosystem"])).not.toContain("npm");
  });
});

describe("every action that the repository runs", () => {
  const FULL_SHA = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;
  const workflowFiles = readdirSync(join(REPOSITORY_ROOT, ".github/workflows")).map(
    (file) => `.github/workflows/${file}`,
  );
  const actionFiles = readdirSync(join(REPOSITORY_ROOT, "tools/github")).map((dir) => `tools/github/${dir}/action.yml`);

  function usedActions(path: string): string[] {
    const document = readYaml(path) as {
      jobs?: Record<string, { steps: WorkflowStep[] }>;
      runs?: { steps: WorkflowStep[] };
    };
    const steps = document.runs?.steps ?? Object.values(document.jobs ?? {}).flatMap((job) => job.steps);
    return steps.flatMap((step) => (step.uses ? [step.uses] : [])).filter((uses) => !uses.startsWith("./"));
  }

  test.each([...workflowFiles, ...actionFiles])("%s pins what it uses to a full commit SHA", (path) => {
    for (const uses of usedActions(path)) expect(uses, `${path}: ${uses}`).toMatch(FULL_SHA);
  });

  test.each(workflowFiles)("%s ends a step when any command of a pipe fails", (path) => {
    const workflow = readYaml(path) as Workflow;
    const lenient = Object.entries(workflow.jobs).flatMap(([job, { steps }]) =>
      steps
        .filter((step) => step.run !== undefined && !Bun.deepEquals(shellOf(workflow, job, step), STEP_SHELL))
        .map((step) => `${job}: ${step.name ?? step.run}`),
    );
    expect(lenient).toEqual([]);
  });

  test.each(actionFiles)("%s ends a step when any command of a pipe fails", (path) => {
    const { steps } = (readYaml(path) as SetupAction).runs;
    const shells = steps.filter((step) => step.run !== undefined).map((step) => step.shell);
    expect(shells).toEqual(shells.map(() => "bash"));
  });
});

describe("repository CI workflow", () => {
  test("fails on formatting and lint drift instead of rewriting it", () => {
    const lint = findStep(ciWorkflow.jobs.lint?.steps ?? [], "Run linter");
    expect(lint?.run).toBe("bun biome check");
  });

  test("checks tracked TypeScript file sizes in a step of its own after the linter", () => {
    const steps = ciWorkflow.jobs.lint?.steps ?? [];
    const linterIndex = steps.findIndex((step) => step.name === "Run linter");
    const sizeSteps = steps.filter((step) => step.run?.includes("lint:size"));
    expect(linterIndex).toBeGreaterThanOrEqual(0);
    expect(sizeSteps.map((step) => step.run)).toEqual([FILE_SIZE_COMMAND]);
    expect(steps.findIndex((step) => step.run === FILE_SIZE_COMMAND)).toBeGreaterThan(linterIndex);
  });

  test("runs the file-size check through a root script that does not shadow Bun's check", () => {
    const { scripts } = JSON.parse(readFileSync(join(REPOSITORY_ROOT, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(scripts["lint:size"]).toBe("bun tools/scripts/check-file-size.ts");
    expect(Object.keys(scripts)).not.toContain("check");
  });

  test.each(Object.keys(ciWorkflow.jobs))("%s checks out the pull request's own head commit", (job) => {
    const checkout = ciWorkflow.jobs[job]?.steps.find((step) => step.uses?.startsWith("actions/checkout"))?.with;
    expect(checkout?.ref).toMatch(/^\$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}$/);
    expect(checkout?.repository).toMatch(
      /^\$\{\{ github\.event\.pull_request\.head\.repo\.full_name \|\| github\.repository \}\}$/,
    );
  });

  test.each([
    { described: SMOKE_TESTED_CLIS, exitCode: 0 },
    { described: SMOKE_TESTED_CLIS.slice(1), exitCode: 1 },
  ])("requires every CLI to describe its commands as JSON (%j)", async ({ described, exitCode }) => {
    const step = findStep(ciWorkflow.jobs.integration?.steps ?? [], "Check CLI self-descriptions");
    if (!step?.run) throw new Error("Missing CLI self-description step");
    for (const cli of SMOKE_TESTED_CLIS) {
      const executable = join(fixture, "packages", cli, "dist/cli.js");
      mkdirSync(join(executable, ".."), { recursive: true });
      const document = described.includes(cli) ? '{"commands":[]}' : '{"name":"legacy"}';
      writeFileSync(executable, `#!/bin/sh\ntest "$*" = "--help --json" && printf '%s\\n' '${document}'\n`);
      chmodSync(executable, EXECUTABLE_MODE);
    }
    expect((await runShell(step.run)).exitCode).toBe(exitCode);
  });

  test.each(BINARY_UNITS)("fails when the release binary of %s cannot be built or is too large", async (unit) => {
    const step = ciWorkflow.jobs.blood?.steps.find(({ run }) => run?.includes(`sh ${unit}/scripts/build-release.sh`));
    if (step?.run === undefined) throw new Error(`No step builds the release binary of ${unit}`);
    mkdirSync(join(fixture, unit, "scripts"), { recursive: true });
    writeFileSync(join(fixture, unit, "scripts/build-release.sh"), `echo "error: $1 ${OVER_BUDGET}" >&2; exit 1\n`);
    const summary = join(fixture, "step-summary.md");
    writeFileSync(summary, "");
    const shell = shellOf(ciWorkflow, "blood", step) ?? [];
    const { exitCode, stderr } = await runProcess([...shell, step.run], {
      cwd: fixture,
      env: {
        GITHUB_OUTPUT: join(fixture, "step-output"),
        GITHUB_STEP_SUMMARY: summary,
        PATH: "/usr/bin:/bin",
        PLATFORM: "linux-arm64",
        RUNNER_ARCH: "ARM64",
        RUNNER_OS: "Linux",
        RUNNER_TEMP: fixture,
      },
    });
    expect({ exitCode, summary: readText(summary) }).toEqual({ exitCode: 1, summary: "" });
    expect(stderr).toContain(OVER_BUDGET);
  });

  test("installs in Integration Tests the very packages that Build packs", () => {
    const packages = { name: "npm-packages", path: `${expression("runner.temp")}/npm-packages` };
    const [build, integration] = ["build", "integration"].map((job) => ciWorkflow.jobs[job]);
    const [buildSteps, integrationSteps] = [build?.steps ?? [], integration?.steps ?? []];
    expect(findStep(buildSteps, "Upload the packed packages")?.with).toMatchObject(packages);
    expect(findStep(integrationSteps, "Download the packed packages")?.with).toEqual(packages);
    expect(integration).toMatchObject({ needs: "build" });
    expect(buildSteps.map(({ run }) => run)).toContain('sh tools/blood/pack-stand-ins.sh "$RUNNER_TEMP/npm-packages"');
    expect(integrationSteps.map(({ run }) => run)).toContain(
      'bun tools/blood/install-test.ts "$RUNNER_TEMP/npm-packages"',
    );
  });

  test("starts on pushes, on pull requests and on dispatch, which is how the release PR gets its checks", () => {
    expect(ciWorkflow.on).toEqual(CI_TRIGGERS);
  });

  test("keys its concurrency by event, so a dispatched run cancels only a superseded dispatch of its ref", () => {
    const group = `ci-${expression("github.event_name")}-${expression("github.event.pull_request.number || github.ref")}`;
    expect(ciWorkflow.concurrency).toEqual({ "cancel-in-progress": true, group });
  });

  test.each(REQUIRED_CHECKS)("runs the required check %s on pull requests and on dispatched runs", (check) => {
    const jobs = Object.values(ciWorkflow.jobs).filter((job) => job.name === check);
    expect(jobs).toHaveLength(1);
    expect([undefined, PULL_REQUEST_OR_DISPATCH_CONDITION]).toContain(jobs[0]?.if);
  });
});

describe("Bun installation in the setup action", () => {
  const DOWNLOAD_AND_RUN = /\b(?:curl|wget)\b|bun\.sh\/install/;
  const installer = setupAction.runs.steps.find((step) => step.uses?.startsWith("oven-sh/setup-bun@"));

  test("uses the pinned setup-bun action with the requested version and no shared cache", () => {
    expect(installer?.with?.["bun-version"]).toMatch(/^\$\{\{ inputs\.bun-version \}\}$/);
    expect(String(installer?.with?.["no-cache"])).toBe("true");
  });

  test("never downloads an installer and runs it", () => {
    for (const step of setupAction.runs.steps) expect(step.run ?? "", step.name).not.toMatch(DOWNLOAD_AND_RUN);
  });
});

describe("dependency install retry", () => {
  const MAX_INSTALL_TIMEOUT_MINUTES = 3;

  test("repeats an install that hangs, and gives a hung attempt little time", () => {
    const options = setupAction.runs.steps.find((step) => step.with?.command)?.with;
    expect(options?.retry_on).toBe("any");
    expect(Number(options?.timeout_minutes)).toBeLessThanOrEqual(MAX_INSTALL_TIMEOUT_MINUTES);
  });

  test("keeps the committed lockfile and repeats a frozen install", async () => {
    const options = setupAction.runs.steps.find((step) => step.with?.command)?.with;
    if (!options?.command) throw new Error("Missing dependency install step");
    writeFileSync(join(fixture, "bun.lock"), "committed lockfile\n");
    writeFileSync(
      join(bin, "bun"),
      [
        "#!/bin/sh",
        'printf "%s\\n" "$*" >> "$INSTALL_CALLS"',
        'if [ "$1" = "clean" ]; then printf "regenerated\\n" > bun.lock; exit 0; fi',
        'test "$1" = "install" && test "$2" = "--frozen-lockfile" || exit 2',
        'if [ ! -f "$INSTALL_ATTEMPT" ]; then touch "$INSTALL_ATTEMPT"; exit 1; fi',
        "exit 0",
      ].join("\n"),
    );
    chmodSync(join(bin, "bun"), EXECUTABLE_MODE);
    await Bun.$`git add bun.lock`.cwd(fixture).quiet();
    await Bun.$`git -c user.name=Test -c user.email=test@example.com -c commit.gpgsign=false commit -qm initial`
      .cwd(fixture)
      .quiet();
    const env = { INSTALL_ATTEMPT: join(fixture, "attempt"), INSTALL_CALLS: join(fixture, "calls") };
    expect((await runShell(options.command, env)).exitCode).toBe(1);
    expect((await runShell(options.new_command_on_retry ?? options.command, env)).exitCode).toBe(0);
    expect(readFileSync(join(fixture, "bun.lock"), "utf8")).toBe("committed lockfile\n");
    expect(readFileSync(env.INSTALL_CALLS, "utf8")).toBe("install --frozen-lockfile\ninstall --frozen-lockfile\n");
  });
});
