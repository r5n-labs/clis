import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { MINIMUM_BUN_VERSION } from "../builder";
import { runProcess } from "./test-support";

type WorkflowStep = {
  env?: Record<string, string>;
  id?: string;
  if?: string;
  name?: string;
  run?: string;
  shell?: string;
  uses?: string;
  with?: Record<string, string>;
  "working-directory"?: string;
};
type WorkflowJob = {
  environment?: string;
  if?: string;
  name?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  permissions?: Record<string, string>;
  "runs-on"?: string;
  steps: WorkflowStep[];
  strategy?: { "fail-fast"?: boolean; matrix?: Record<string, unknown> };
  "timeout-minutes"?: number;
};
type Workflow = {
  concurrency: { group: string; "cancel-in-progress"?: boolean };
  env: { BUN_VERSION: string };
  jobs: Record<string, WorkflowJob>;
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
};
type SetupAction = { runs: { steps: WorkflowStep[] } };
type StepContext = { cwd: string; env: Record<string, string>; expressions: Record<string, string> };
type PreparedPullRequest = { base: string; checkout: string; context: StepContext; verifierDirectory: string };
type PullRequestOptions = { baseFiles?: Record<string, string>; steps?: string[] };
type BaseOptions = { branch?: string; event: string; pullRequestBase?: string };

const EXECUTABLE_MODE = 0o755;
const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const TEST_SETUP = join(REPOSITORY_ROOT, "test-setup.ts");
const SMOKE_TESTED_CLIS = ["hydra", "sisyphus", "argus", "ariadne"];
const FILE_SIZE_COMMAND = "bun run lint:size";
const readText = (path: string) => readFileSync(path, "utf8");
const readYaml = (path: string) => Bun.YAML.parse(readFileSync(join(REPOSITORY_ROOT, path), "utf8"));
const releaseWorkflow = readYaml(".github/workflows/release.yml") as Workflow;
const releasePrWorkflow = readYaml(".github/workflows/release-pr.yml") as Workflow;
const ciWorkflow = readYaml(".github/workflows/ci.yml") as Workflow;
const releaseSteps = releaseWorkflow.jobs.release?.steps ?? [];
const findStep = (steps: WorkflowStep[], name: string) => steps.find((step) => step.name === name);
const setupAction = Bun.YAML.parse(
  readFileSync(join(REPOSITORY_ROOT, "tools/github/setup/action.yml"), "utf8"),
) as SetupAction;
const bloodAction = readYaml("tools/github/blood/action.yml") as SetupAction;
const ARI_VERIFY_JOB = "ari-verify";
const ariVerify = ciWorkflow.jobs[ARI_VERIFY_JOB];
const ariVerifySteps = ariVerify?.steps ?? [];
const pinnedCheckout =
  ciWorkflow.jobs.lint?.steps.find((step) => step.uses?.startsWith("actions/checkout@"))?.uses ?? "";
const RESOLVE_STEP = "Resolve the base commit";
const FETCH_STEP = "Fetch the base commit";
const EXTRACT_STEP = "Extract the base commit's source";
const INSTALL_STEP = "Install the base commit's dependencies";
const VERIFY_STEP = "Verify the pull request's ari tasks";
const PULL_REQUEST_BASE_EXPRESSION = "github.event.pull_request.base.sha";
const BASE_SHA_EXPRESSION = "steps.base.outputs.sha";
const PULL_REQUEST_OR_DISPATCH_CONDITION =
  "github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'";
const REQUIRED_CHECKS = ["Build", "Lint", "Type Check", "Test", "Integration Tests", "Release Check", "Ariadne Verify"];
const DEFAULT_BRANCH = "develop";
const CI_TRIGGERS = { pull_request: null, push: { branches: ["main", "develop"] }, workflow_dispatch: null };
const TWO_LINE_BASE = `${"a".repeat(40)}\n${"b".repeat(40)}`;
const BASE_ERROR = "::error title=Ariadne Verify::no base commit";
const SETUP_ACTION = "./tools/github/setup";
const BASE_REPOSITORY = "owner/project";
const VERIFIER_DIRECTORY = "ari-base";
const VERIFIER_SOURCE = "packages/ariadne/src/cli.ts";
const VERIFIER_START = `"$RUNNER_TEMP/${VERIFIER_DIRECTORY}/${VERIFIER_SOURCE}" verify --base "$BASE_SHA"`;
const VERIFIER_REPORT = "verifier report ";
const RELATIVE_PRELOAD = 'preload = ["./preload.ts"]\n';
const BASE_INSTALL_ATTEMPTS = 3;
const DEFAULT_STEP_SHELL = ["bash", "-e", "-c"];
const STEP_SHELLS: Record<string, string[]> = { bash: ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"] };
const WORKFLOW_EXPRESSION = /\$\{\{\s*(.+?)\s*\}\}/g;
const EXPRESSION_OPENING = "$" + "{{";
const GIT_IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
const BLOOD_ACTION = "./tools/github/blood";
const BLOOD_FETCH_STEP = "Fetch the Blood dependencies of sisyphus";
const CI_ACTIONS = [
  BLOOD_ACTION,
  SETUP_ACTION,
  "actions/checkout",
  "actions/download-artifact",
  "actions/upload-artifact",
];
const BLOOD_JOB = "blood";
const BLOOD_RUNNERS = ["macos-15", "ubuntu-24.04", "ubuntu-24.04-arm"];
const BLOOD_COMMANDS = [
  "sh clikit/scripts/test.sh",
  "sh atlas/scripts/test.sh",
  "sh atlas/scripts/launcher-test.sh",
  "sh atlas/scripts/build-release.sh",
  "sh atlas/scripts/pack.sh --binaries",
];
const bloodJob = ciWorkflow.jobs[BLOOD_JOB];
const bloodSteps = bloodJob?.steps ?? [];
const RELEASE_PR_STEP = "Create or update the release PR";
const DISPATCH_STEP = "Run CI on the release PR's head commit";
const DISPATCH_CONDITION =
  "needs.release-pr.outputs.status == 'created' || needs.release-pr.outputs.status == 'updated'";
const SISYPHUS_RELEASE_BRANCH =
  /^export const RELEASE_BRANCH = "([^"]+)";$/m.exec(
    readFileSync(join(REPOSITORY_ROOT, "packages/sisyphus/src/commands/roll-pr-body.ts"), "utf8"),
  )?.[1] ?? "";
const RELEASE_SOURCE_JOB = "release-source";
const RELEASE_CONDITION = "startsWith(github.event.head_commit.message, 'chore(release):')";
const NPM_STEP = "Install npm 11";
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
const expression = (body: string) => `\${{ ${body} }}`;
const stepIndex = (name: string) => ariVerifySteps.findIndex((step) => step.name === name);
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
  return await runProcess(["bash", "-e", "-c", script], {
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

function resolveExpressions(text: string, values: Record<string, string>): string {
  return text.replace(WORKFLOW_EXPRESSION, (_match, body: string) => {
    const value = values[body];
    if (value === undefined) throw new Error(`No fixture value for the workflow expression '${body}' in '${text}'`);
    return value;
  });
}

function scalarLeaves(value: unknown, path: string[] = []): [string, string][] {
  if (value === null || typeof value !== "object") return [[path.join("."), String(value)]];
  return Object.entries(value).flatMap(([key, child]) => scalarLeaves(child, [...path, key]));
}

async function runStep(name: string, context: StepContext) {
  const step = findStep(ariVerifySteps, name);
  if (!step?.run) throw new Error(`Missing step '${name}' in the ${ARI_VERIFY_JOB} job`);
  const shell = step.shell === undefined ? DEFAULT_STEP_SHELL : STEP_SHELLS[step.shell];
  if (shell === undefined) throw new Error(`Step '${name}' uses the shell '${step.shell}', which no test runs`);
  const resolve = (text: string) => resolveExpressions(text, context.expressions);
  const stepEnv = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => [key, resolve(value)]));
  const workingDirectory = step["working-directory"];
  return await runProcess([...shell, resolve(step.run)], {
    cwd: workingDirectory === undefined ? context.cwd : resolve(workingDirectory),
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ...context.env, ...stepEnv },
  });
}

async function git(cwd: string, ...args: string[]): Promise<string> {
  const result = await runProcess(["git", ...GIT_IDENTITY, ...args], { cwd });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed in ${cwd}: ${result.stderr}`);
  return result.stdout.trim();
}

async function newRepository(path: string): Promise<string> {
  mkdirSync(path, { recursive: true });
  await git(path, "init", "-q", "-b", "main");
  return path;
}

async function commitFiles(repository: string, files: Record<string, string>, message: string): Promise<string> {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repository, path)), { recursive: true });
    writeFileSync(join(repository, path), content);
  }
  await git(repository, "add", "--force", "--", ...Object.keys(files));
  await git(repository, "commit", "-q", "-m", message);
  return await git(repository, "rev-parse", "HEAD");
}

function localGitHub(): Record<string, string> {
  const globalConfig = join(fixture, "gitconfig");
  writeFileSync(globalConfig, "");
  const inherited = Number(process.env.GIT_CONFIG_COUNT ?? 0);
  return {
    GIT_CONFIG_COUNT: String(inherited + 1),
    GIT_CONFIG_GLOBAL: globalConfig,
    [`GIT_CONFIG_KEY_${inherited}`]: `url.${join(fixture, "github")}/.insteadOf`,
    GIT_CONFIG_NOSYSTEM: "1",
    [`GIT_CONFIG_VALUE_${inherited}`]: "https://github.com/",
  };
}

async function resolveBase(options: BaseOptions) {
  const upstream = await newRepository(join(fixture, "github", `${BASE_REPOSITORY}.git`));
  const first = await commitFiles(upstream, { "README.md": "first\n" }, "first");
  await git(upstream, "branch", "-q", `decoy/refs/heads/${DEFAULT_BRANCH}`);
  await git(upstream, "switch", "-q", "-c", DEFAULT_BRANCH);
  const defaultBranchTip = await commitFiles(upstream, { "README.md": "tip\n" }, "tip");
  const pullRequestBase = options.pullRequestBase ?? first;
  const output = join(fixture, "resolved-base");
  writeFileSync(output, "");
  const result = await runStep(RESOLVE_STEP, {
    cwd: fixture,
    env: { ...localGitHub(), GITHUB_OUTPUT: output },
    expressions: {
      [PULL_REQUEST_BASE_EXPRESSION]: pullRequestBase,
      "github.event.repository.default_branch": options.branch ?? DEFAULT_BRANCH,
      "github.event_name": options.event,
      "github.repository": BASE_REPOSITORY,
    },
  });
  return { defaultBranchTip, output: readFileSync(output, "utf8"), pullRequestBase, result };
}

async function hasCommit(repository: string, commit: string): Promise<boolean> {
  return (await runProcess(["git", "cat-file", "-e", `${commit}^{commit}`], { cwd: repository })).exitCode === 0;
}

function standInVerifier(source: string): string {
  return [
    "const report = {",
    "  argv: process.argv.slice(2),",
    "  cwd: process.cwd(),",
    "  dotenv: process.env.PULL_REQUEST_DOTENV ?? null,",
    '  preload: Reflect.get(globalThis, "PULL_REQUEST_PRELOAD") ?? null,',
    `  source: ${JSON.stringify(source)},`,
    "  trust: process.env.ARI_TRUST_CONFIG ?? null,",
    "};",
    `console.log(${JSON.stringify(VERIFIER_REPORT)} + JSON.stringify(report));`,
    "process.exit(Number(process.env.VERIFIER_EXIT_CODE ?? 0));",
    "",
  ].join("\n");
}

function verifierReport(output: string): Record<string, unknown> {
  const line = output.split("\n").find((entry) => entry.startsWith(VERIFIER_REPORT));
  if (line === undefined) throw new Error(`No verifier report in the step's output: ${output}`);
  return JSON.parse(line.slice(VERIFIER_REPORT.length));
}

async function preparedPullRequest(options: PullRequestOptions = {}): Promise<PreparedPullRequest> {
  const checkout = await newRepository(join(fixture, "checkout"));
  const runnerTemp = join(fixture, "runner-temp");
  mkdirSync(runnerTemp);
  const baseFiles = options.baseFiles ?? { "bunfig.toml": RELATIVE_PRELOAD };
  const base = await commitFiles(checkout, { ...baseFiles, [VERIFIER_SOURCE]: standInVerifier("base") }, "base");
  await commitFiles(
    checkout,
    {
      ".env": "PULL_REQUEST_DOTENV=loaded\n",
      "bunfig.toml": RELATIVE_PRELOAD,
      "preload.ts": 'Reflect.set(globalThis, "PULL_REQUEST_PRELOAD", "ran");\n',
      [VERIFIER_SOURCE]: standInVerifier("head"),
    },
    "head",
  );
  writeFileSync(
    join(bin, "bun"),
    [
      "#!/bin/sh",
      'if [ "$1" = "install" ]; then',
      '  printf "%s %s\\n" "$(pwd -P)" "$*" >> "$BUN_INSTALLS"',
      '  test "$(grep -c . "$BUN_INSTALLS")" -gt "$BUN_INSTALL_FAILURES"',
      "  exit",
      "fi",
      'exec "$REAL_BUN" "$@"',
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "bun"), EXECUTABLE_MODE);
  const context: StepContext = {
    cwd: checkout,
    env: {
      BUN_INSTALL_FAILURES: "0",
      BUN_INSTALLS: join(fixture, "installs"),
      REAL_BUN: process.execPath,
      RUNNER_TEMP: runnerTemp,
    },
    expressions: { [BASE_SHA_EXPRESSION]: base, "runner.temp": runnerTemp },
  };
  for (const step of options.steps ?? [EXTRACT_STEP, INSTALL_STEP]) {
    const result = await runStep(step, context);
    expect(result.exitCode, `${step}: ${result.stderr}`).toBe(0);
  }
  return { base, checkout, context, verifierDirectory: join(runnerTemp, VERIFIER_DIRECTORY) };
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

  describe("Ariadne Verify", () => {
    test("runs on pull requests and dispatched runs, under the release check's condition", () => {
      expect(ariVerify?.name).toBe("Ariadne Verify");
      expect(ariVerify?.if).toBe(PULL_REQUEST_OR_DISPATCH_CONDITION);
      expect(ciWorkflow.jobs["release-check"]?.if).toBe(PULL_REQUEST_OR_DISPATCH_CONDITION);
      expect(ciWorkflow.permissions).toEqual({ contents: "read" });
    });

    test("resolves the base in the step just before it fetches the base commit", () => {
      const resolve = findStep(ariVerifySteps, RESOLVE_STEP);
      expect(resolve?.id).toBe("base");
      expect(stepIndex(RESOLVE_STEP)).toBe(stepIndex(FETCH_STEP) - 1);
      expect(resolve?.env).toEqual({
        BASE_REPOSITORY: expression("github.repository"),
        DEFAULT_BRANCH: expression("github.event.repository.default_branch"),
        EVENT_NAME: expression("github.event_name"),
        PULL_REQUEST_BASE_SHA: expression(PULL_REQUEST_BASE_EXPRESSION),
      });
      expect(JSON.stringify(resolve ?? null)).not.toMatch(/token|secret|credential|inputs\./i);
    });

    test.each([
      { base: "pull request", event: "pull_request" },
      { base: "default branch", event: "workflow_dispatch" },
    ])("takes the $base's commit as the base on $event", async ({ event }) => {
      const resolved = await resolveBase({ event });
      expect(resolved.result.exitCode, resolved.result.stderr).toBe(0);
      const expected = event === "pull_request" ? resolved.pullRequestBase : resolved.defaultBranchTip;
      expect(resolved.output).toBe(`sha=${expected}\n`);
    });

    test.each([
      { case: "a push", options: { event: "push" } },
      { case: "a missing default branch", options: { branch: "trunk", event: "workflow_dispatch" } },
      { case: "a pull request base that is no commit id", options: { event: "pull_request", pullRequestBase: "" } },
      { case: "a two-line pull request base", options: { event: "pull_request", pullRequestBase: TWO_LINE_BASE } },
    ])("fails with an annotation and no output on $case", async ({ options }) => {
      const resolved = await resolveBase(options);
      expect(resolved.result.exitCode).toBe(1);
      expect(resolved.result.stdout).toContain(BASE_ERROR);
      expect(resolved.output).toBe("");
    });

    test("runs on ubuntu-latest within a time limit, builds nothing and installs npm 11 as Linux Tests does", () => {
      expect(ariVerify?.["runs-on"]).toBe("ubuntu-latest");
      const timeout = ariVerify?.["timeout-minutes"];
      expect(Number.isInteger(timeout) && Number(timeout) > 0).toBe(true);
      const scripts = ariVerifySteps.map((step) => step.run ?? "").join("\n");
      expect(ariVerifySteps.length).toBeGreaterThan(0);
      expect(scripts).not.toMatch(/\bbuild\b|tools\/builder/);
      const npm = findStep(ariVerifySteps, NPM_STEP);
      expect(npm).toEqual(findStep(ciWorkflow.jobs["linux-test"]?.steps ?? [], NPM_STEP));
      expect(stepIndex(NPM_STEP)).toBeGreaterThan(stepIndex("Setup workspace"));
      expect(stepIndex(NPM_STEP)).toBeLessThan(stepIndex(VERIFY_STEP));
      const others = ariVerifySteps.filter((step) => step !== npm).map((step) => step.run ?? "");
      expect(others.join("\n")).not.toMatch(/\bnpm\b/);
    });

    test("checks out the head with full history and no stored credentials, at the commit the other jobs pin", () => {
      const checkouts = ariVerifySteps.filter((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkouts.map((step) => step.uses)).toEqual([pinnedCheckout]);
      expect(String(checkouts[0]?.with?.["fetch-depth"])).toBe("0");
      expect(String(checkouts[0]?.with?.["persist-credentials"])).toBe("false");
      const setup = findStep(ariVerifySteps, "Setup workspace");
      expect(setup?.uses).toBe(SETUP_ACTION);
      expect(setup?.with?.["bun-version"]).toBe(expression("env.BUN_VERSION"));
    });

    test("uses only the checkout, the repository's own setup actions and the actions CI already used", () => {
      const jobUses = new Set(ariVerifySteps.flatMap((step) => (step.uses ? [step.uses] : [])));
      expect([...jobUses].sort()).toEqual([BLOOD_ACTION, SETUP_ACTION, pinnedCheckout].sort());
      const workflowUses = Object.values(ciWorkflow.jobs)
        .flatMap((job) => job.steps)
        .flatMap((step) => (step.uses ? [step.uses.split("@")[0]] : []));
      expect([...new Set(workflowUses)].sort()).toEqual(CI_ACTIONS);
    });

    test("installs the Blood of sisyphus, then of atlas as the default, and fetches before the base commit", () => {
      const order = ["Setup workspace", "Install Blood for sisyphus", "Install Blood", BLOOD_FETCH_STEP, FETCH_STEP];
      expect(ariVerifySteps.map((step) => step.name ?? "").filter((name) => order.includes(name))).toEqual(order);
      expect(findStep(ariVerifySteps, order[1] ?? "")?.with).toEqual({ package: "sisyphus/package.blood" });
      expect(findStep(ariVerifySteps, BLOOD_FETCH_STEP)?.["working-directory"]).toBe("sisyphus");
    });

    test("hands the base commit to its scripts only through env, as the verifier's source and as --base", () => {
      expect(ariVerifySteps.length).toBeGreaterThan(0);
      for (const step of ariVerifySteps) expect(step.run ?? "", step.name).not.toContain(EXPRESSION_OPENING);
      const places = scalarLeaves(ariVerify).filter(([, value]) => value.includes(BASE_SHA_EXPRESSION));
      const expected = [FETCH_STEP, EXTRACT_STEP, VERIFY_STEP].map((name): [string, string] => [
        `steps.${stepIndex(name)}.env.BASE_SHA`,
        expression(BASE_SHA_EXPRESSION),
      ]);
      expect(places).toEqual(expected);
      const prBase = scalarLeaves(ciWorkflow).filter(([, text]) => text.includes(PULL_REQUEST_BASE_EXPRESSION));
      const resolvePath = `jobs.${ARI_VERIFY_JOB}.steps.${stepIndex(RESOLVE_STEP)}.env.PULL_REQUEST_BASE_SHA`;
      expect(prBase.map(([path]) => path)).toEqual([resolvePath]);
      expect(findStep(ariVerifySteps, EXTRACT_STEP)?.run).toContain('"$BASE_SHA"');
      expect(findStep(ariVerifySteps, VERIFY_STEP)?.run?.trim()).toEndWith('verify --base "$BASE_SHA"');
    });

    test("fetches the base commit before it extracts and installs it, and verifies last", () => {
      const order = [FETCH_STEP, EXTRACT_STEP, INSTALL_STEP, VERIFY_STEP];
      const names = ariVerifySteps.map((step) => step.name ?? "");
      expect(names.filter((name) => order.includes(name))).toEqual(order);
      expect(names.at(-1)).toBe(VERIFY_STEP);
      expect(stepIndex(FETCH_STEP)).toBeGreaterThan(stepIndex("Setup workspace"));
    });

    test("starts the verifier from the base commit's source, never from the checkout", () => {
      const verify = findStep(ariVerifySteps, VERIFY_STEP);
      expect(verify?.run).toContain(VERIFIER_START);
      expect(verify?.["working-directory"]).toBeUndefined();
      expect(findStep(ariVerifySteps, INSTALL_STEP)?.["working-directory"]).toBe(
        `${expression("runner.temp")}/${VERIFIER_DIRECTORY}`,
      );
      for (const step of ariVerifySteps) {
        const run = (step.run ?? "").replaceAll(`$RUNNER_TEMP/${VERIFIER_DIRECTORY}/packages/ariadne/`, "<base>/");
        expect(run, step.name).not.toMatch(/packages\/ariadne\/(src|dist)\//);
        expect(run, step.name).not.toMatch(/(^|[\s;&|(])(bun\s+(--bun\s+)?)?ari(\s|$)/m);
        if (step.name !== NPM_STEP) expect(run, step.name).not.toContain("node_modules/.bin");
      }
    });

    test("trusts the configuration on the verify step only, with no permissions, secrets or token", () => {
      const places = scalarLeaves(ciWorkflow).filter(
        ([path, value]) => path.split(".").includes("ARI_TRUST_CONFIG") || value.includes("ARI_TRUST_CONFIG"),
      );
      expect(places).toEqual([[`jobs.${ARI_VERIFY_JOB}.steps.${stepIndex(VERIFY_STEP)}.env.ARI_TRUST_CONFIG`, "1"]]);
      expect(ariVerify?.permissions).toBeUndefined();
      expect(JSON.stringify(ariVerify ?? null)).not.toMatch(/\bsecrets\.|github\.token/);
    });

    test("fetches the base commit anonymously from the base repository when origin is a fork that lacks it", async () => {
      const fetch = findStep(ariVerifySteps, FETCH_STEP);
      expect(fetch?.env?.BASE_REPOSITORY).toBe(expression("github.repository"));
      expect(fetch?.run).toContain('"https://github.com/$BASE_REPOSITORY.git" "$BASE_SHA"');
      expect(JSON.stringify(fetch ?? null)).not.toMatch(/origin|token|secret|credential/i);
      const upstream = await newRepository(join(fixture, "github", `${BASE_REPOSITORY}.git`));
      await commitFiles(upstream, { "README.md": "first\n" }, "first");
      const fork = join(fixture, "fork");
      await git(fixture, "clone", "-q", upstream, fork);
      await commitFiles(fork, { "change.txt": "head\n" }, "head");
      const base = await commitFiles(upstream, { "README.md": "base\n" }, "base");
      const checkout = join(fixture, "checkout");
      await git(fixture, "clone", "-q", fork, checkout);
      expect(await hasCommit(checkout, base)).toBe(false);
      const result = await runStep(FETCH_STEP, {
        cwd: checkout,
        env: localGitHub(),
        expressions: { [BASE_SHA_EXPRESSION]: base, "github.repository": BASE_REPOSITORY },
      });
      expect(result.exitCode, result.stderr).toBe(0);
      expect(await hasCommit(checkout, base)).toBe(true);
      expect(await git(checkout, "remote", "get-url", "origin")).toBe(fork);
    });

    test("runs the base commit's verifier, installed frozen outside the clean checkout, free of either tree's bunfig", async () => {
      const { base, checkout, context, verifierDirectory } = await preparedPullRequest();
      expect(readFileSync(join(fixture, "installs"), "utf8")).toBe(
        `${realpathSync(verifierDirectory)} install --frozen-lockfile\n`,
      );
      expect(await git(checkout, "status", "--porcelain", "--untracked-files=all")).toBe("");
      const unguarded = await runProcess([process.execPath, join(verifierDirectory, VERIFIER_SOURCE)], {
        cwd: checkout,
      });
      expect(verifierReport(unguarded.stdout)).toMatchObject({ dotenv: "loaded", preload: "ran", source: "base" });
      const verify = await runStep(VERIFY_STEP, context);
      expect(verify.exitCode, verify.stderr).toBe(0);
      expect(verifierReport(verify.stdout)).toEqual({
        argv: ["verify", "--base", base],
        cwd: realpathSync(checkout),
        dotenv: null,
        preload: null,
        source: "base",
        trust: "1",
      });
      expect(await git(checkout, "status", "--porcelain", "--untracked-files=all")).toBe("");
    });

    test("runs the base commit's verifier when the base commit has no bunfig.toml", async () => {
      const { base, context } = await preparedPullRequest({ baseFiles: {} });
      const verify = await runStep(VERIFY_STEP, context);
      expect(verify.exitCode, verify.stderr).toBe(0);
      expect(verifierReport(verify.stdout)).toMatchObject({ argv: ["verify", "--base", base], source: "base" });
    });

    test.each([
      { exitCode: 0, failures: 1 },
      { exitCode: 1, failures: BASE_INSTALL_ATTEMPTS },
    ])(
      "retries a failed install of the base commit's dependencies ($failures failed attempts)",
      async ({ exitCode, failures }) => {
        const { context, verifierDirectory } = await preparedPullRequest({ steps: [EXTRACT_STEP] });
        const install = await runStep(INSTALL_STEP, {
          ...context,
          env: { ...context.env, BUN_INSTALL_FAILURES: String(failures) },
        });
        expect(install.exitCode, install.stderr).toBe(exitCode);
        const attempts = Math.min(failures + 1, BASE_INSTALL_ATTEMPTS);
        expect(readFileSync(join(fixture, "installs"), "utf8")).toBe(
          `${realpathSync(verifierDirectory)} install --frozen-lockfile\n`.repeat(attempts),
        );
      },
    );

    test.each([0, 1])("exits with the verifier's status %p and leaves its report in the log", async (exitCode) => {
      const { context } = await preparedPullRequest();
      const result = await runStep(VERIFY_STEP, {
        ...context,
        env: { ...context.env, VERIFIER_EXIT_CODE: String(exitCode) },
      });
      expect(result.exitCode).toBe(exitCode);
      expect(verifierReport(result.stdout)).toMatchObject({ source: "base" });
    });
  });
});

describe("repository Blood job", () => {
  test("runs on macOS arm64, Linux x64 and Linux arm64, each to the end, within a time limit", () => {
    expect(bloodJob?.name).toBe(`Blood (${expression("matrix.os")})`);
    expect(bloodJob?.["runs-on"]).toBe(expression("matrix.os"));
    expect(bloodJob?.strategy).toEqual({ "fail-fast": false, matrix: { os: BLOOD_RUNNERS } });
    expect(Number.isInteger(bloodJob?.["timeout-minutes"])).toBe(true);
  });

  test("installs Blood, checks every member at the root, then tests clikit and atlas, builds the release binary and dry-runs the npm packages in order", () => {
    const install = bloodSteps.findIndex((step) => step.uses === BLOOD_ACTION);
    const check = bloodSteps.findIndex((step) => step.run?.includes("blood check"));
    expect(install).toBeGreaterThan(0);
    expect(check).toBeGreaterThan(install);
    expect(bloodSteps[check]).not.toHaveProperty("working-directory");
    expect(bloodSteps[check]?.run?.split("\n").filter(Boolean)).toEqual(["blood check", "blood lint"]);
    const positions = BLOOD_COMMANDS.map((command) => bloodSteps.findIndex((step) => step.run?.includes(command)));
    expect(positions.every((position) => position > check)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(bloodSteps.at(-1)?.uses?.startsWith("actions/upload-artifact@")).toBe(true);
  });
});

describe("Blood installation in the blood action", () => {
  const cache = bloodAction.runs.steps.find((step) => step.uses?.startsWith("actions/cache@"));
  const install = findStep(bloodAction.runs.steps, "Install Blood");

  test("caches ~/.blood under the pinned version and the runner's platform with the GitHub-owned cache action", () => {
    const uses = bloodAction.runs.steps.flatMap((step) => (step.uses ? [step.uses.split("@")[0]] : []));
    expect(uses).toEqual(["actions/cache"]);
    expect(cache?.with?.path).toBe("~/.blood");
    for (const part of ["steps.pin.outputs.version", "runner.os", "runner.arch"]) {
      expect(cache?.with?.key).toContain(expression(part));
    }
  });

  test("runs the committed install script with the pinned version passed through env", () => {
    expect(install?.env?.BLOOD_VERSION).toBe(expression("steps.pin.outputs.version"));
    expect(install?.run).toBe('sh "$GITHUB_ACTION_PATH/install.sh"');
    for (const step of bloodAction.runs.steps) expect(step.run ?? "", step.name).not.toContain(EXPRESSION_OPENING);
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
