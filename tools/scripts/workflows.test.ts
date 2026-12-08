import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MINIMUM_BUN_VERSION } from "../builder";
import { runProcess } from "./test-support";

type WorkflowStep = { if?: string; name?: string; run?: string; uses?: string; with?: Record<string, string> };
type Workflow = {
  concurrency: { group: string };
  env: { BUN_VERSION: string };
  jobs: Record<string, { environment?: string; if?: string; steps: WorkflowStep[] }>;
  on: Record<string, unknown>;
};
type SetupAction = { runs: { steps: WorkflowStep[] } };

const EXECUTABLE_MODE = 0o755;
const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const TEST_SETUP = join(REPOSITORY_ROOT, "test-setup.ts");
const SMOKE_TESTED_CLIS = ["hydra", "sisyphus", "atlas", "argus", "ariadne"];
const FILE_SIZE_COMMAND = "bun run lint:size";
const readYaml = (path: string) => Bun.YAML.parse(readFileSync(join(REPOSITORY_ROOT, path), "utf8"));
const releaseWorkflow = readYaml(".github/workflows/release.yml") as Workflow;
const releasePrWorkflow = readYaml(".github/workflows/release-pr.yml") as Workflow;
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
  return await runProcess(["bash", "-e", "-c", script], {
    cwd: fixture,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, ...extraEnv },
  });
}

describe("repository release workflow", () => {
  test("publishes only a release commit that lands on develop, and cannot be started by hand", () => {
    expect(releaseWorkflow.on).toEqual({ push: { branches: ["develop"] } });
    expect(releaseWorkflow.jobs.release?.if).toBe("startsWith(github.event.head_commit.message, 'chore(release):')");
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

  test("runs on pushes to develop and skips its own release commits, not commits that mention one", () => {
    expect(releasePrWorkflow.jobs["release-pr"]?.if).toBe(
      "!startsWith(github.event.head_commit.message, 'chore(release):')",
    );
  });

  test("checks out the full history that the commit analysis needs", () => {
    const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@"));
    expect(String(checkout?.with?.["fetch-depth"])).toBe("0");
  });

  test("serialises updates so that concurrent pushes do not race to force-push the release branch", () => {
    expect(releasePrWorkflow.concurrency.group).toContain("github.ref_name");
    expect(findStep(steps, "Create or update the release PR")?.run).toContain("bun sis actions release-pr --json");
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
