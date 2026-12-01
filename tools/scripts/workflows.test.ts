import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MINIMUM_BUN_VERSION } from "../builder";

type WorkflowStep = { if?: string; name?: string; run?: string; uses?: string; with?: Record<string, string> };
type Workflow = {
  concurrency: { group: string };
  env: { BUN_VERSION: string };
  jobs: Record<string, { if?: string; steps: WorkflowStep[] }>;
};
type SetupAction = { runs: { steps: WorkflowStep[] } };

const EXECUTABLE_MODE = 0o755;
const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const TEST_SETUP = join(REPOSITORY_ROOT, "test-setup.ts");
const SMOKE_TESTED_CLIS = ["hydra", "sisyphus", "atlas", "argus", "ariadne"];
const readYaml = (path: string) => Bun.YAML.parse(readFileSync(join(REPOSITORY_ROOT, path), "utf8"));
const releaseWorkflow = readYaml(".github/workflows/release.yml") as Workflow;
const ciWorkflow = readYaml(".github/workflows/ci.yml") as Workflow;
const releaseSteps = releaseWorkflow.jobs.release?.steps ?? [];
const findStep = (steps: WorkflowStep[], name: string) => steps.find((step) => step.name === name);
const setupAction = Bun.YAML.parse(
  readFileSync(join(REPOSITORY_ROOT, "tools/github/setup/action.yml"), "utf8"),
) as SetupAction;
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
  const child = Bun.spawn(["bash", "-e", "-c", script], {
    cwd: fixture,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ...extraEnv },
    stderr: "pipe",
    stdout: "pipe",
  });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, stderr, stdout };
}

describe("repository release workflow", () => {
  test.each([
    { active: false, pending: false, stones: [] },
    { active: true, pending: true, stones: [] },
    { active: false, pending: true, stones: [{ name: "fix" }] },
  ])("detects pending work for %j", async ({ active, pending, stones }) => {
    const resetStep = findStep(releaseSteps, "Reset release state");
    const checkStep = findStep(releaseSteps, "Check for pending stones");
    const rollStep = findStep(releaseSteps, "Roll release");
    expect(rollStep?.if).toBe("env.RELEASE_PENDING == 'true'");
    if (!resetStep?.run) throw new Error("Missing release state reset script");
    if (!checkStep?.run) throw new Error("Missing release check script");
    writeFileSync(join(bin, "bun"), '#!/bin/sh\nprintf "%s\\n" "$TEST_STONES_JSON"\n');
    chmodSync(join(bin, "bun"), EXECUTABLE_MODE);
    const envFile = join(fixture, "github env");
    expect((await runShell(resetStep.run, { GITHUB_ENV: envFile })).exitCode).toBe(0);
    const releaseDirectory = readFileSync(envFile, "utf8").match(/^SIS_RELEASE_DIR=(.+)$/m)?.[1];
    expect(releaseDirectory).toBe(".git/sisyphus/release");
    if (!releaseDirectory) throw new Error("Missing exported release directory");
    if (active) {
      mkdirSync(join(fixture, releaseDirectory), { recursive: true });
      writeFileSync(join(fixture, releaseDirectory, "active.json"), "{}");
    }
    const result = await runShell(checkStep.run, {
      GITHUB_ENV: envFile,
      SIS_RELEASE_DIR: releaseDirectory,
      TEST_STONES_JSON: JSON.stringify({ stones }),
    });
    expect(result.exitCode).toBe(0);
    expect(readFileSync(envFile, "utf8")).toContain(`RELEASE_PENDING=${pending}\n`);
  });
});

describe("repository release workflow safeguards", () => {
  test("lints and tests before rolling, under the same condition as the roll", () => {
    const rollIndex = releaseSteps.findIndex((step) => step.name === "Roll release");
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

  test("skips only its own release commits, not commits that mention one", () => {
    expect(releaseWorkflow.jobs.release?.if).toBe("!startsWith(github.event.head_commit.message, 'release(🎉):')");
  });

  test("queues releases per branch and resumes a ledger saved by an earlier run on that branch", () => {
    expect(releaseWorkflow.concurrency.group).toContain("github.ref");
    const restore = findStep(releaseSteps, "Restore release state")?.with;
    const save = findStep(releaseSteps, "Save release state")?.with;
    expect(restore?.["restore-keys"]).toMatch(/^sisyphus-release-\$\{\{ github\.ref_name \}\}-$/);
    expect(restore?.key).toBe(save?.key);
    expect(save?.key?.startsWith(restore?.["restore-keys"] ?? "<missing>")).toBe(true);
  });

  test.each([
    [".github/workflows/ci.yml", ciWorkflow],
    [".github/workflows/release.yml", releaseWorkflow],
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

describe("repository CI workflow", () => {
  test("fails on formatting and lint drift instead of rewriting it", () => {
    const lint = findStep(ciWorkflow.jobs.lint?.steps ?? [], "Run linter");
    expect(lint?.run).toBe("bun biome check");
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
});

describe("dependency install retry", () => {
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
