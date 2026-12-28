import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { runProcess } from "./test-support";
import { STEP_SHELL } from "./workflow-steps";

type Step = {
  env?: Record<string, string>;
  if?: string;
  name?: string;
  run?: string;
  uses?: string;
  with?: Record<string, string | boolean>;
  "working-directory"?: string;
};
type Job = {
  environment?: string;
  if?: string;
  name?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  permissions?: Record<string, string>;
  "runs-on"?: string;
  steps: Step[];
  strategy?: { "fail-fast"?: boolean; matrix?: Record<string, unknown> };
};
type Workflow = { env: Record<string, string>; jobs: Record<string, Job> };
type Action = { inputs: Record<string, { default?: string }>; runs: { steps: Step[] } };

const REPOSITORY_ROOT = join(import.meta.dir, "../..");
const RELEASE_UNITS = join(REPOSITORY_ROOT, "tools/scripts/release-units.ts");
const readYaml = (path: string) => Bun.YAML.parse(readFileSync(join(REPOSITORY_ROOT, path), "utf8"));
const releaseWorkflow = readYaml(".github/workflows/release.yml") as Workflow;
const ciWorkflow = readYaml(".github/workflows/ci.yml") as Workflow;
const setupAction = readYaml("tools/github/setup/action.yml") as Action;
const jobs = releaseWorkflow.jobs;
const bloodAction = readYaml("tools/github/blood/action.yml") as Action;
const expression = (body: string) => `\${{ ${body} }}`;
const EXPRESSION_OPENING = "$" + "{{";
const RELEASE_CONDITION = "startsWith(github.event.head_commit.message, 'chore(release):')";
const RELEASED = "needs.plan.outputs.released == 'true'";
const BUILD_STEP = "Build the release binary";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const BUDGET = 64;
const LONGEST_RUN_DAYS = 30;
const EXECUTABLE_MODE = 0o755;
const PLATFORMS = ["darwin-arm64", "linux-x64", "linux-arm64"];
const plan = jobs.plan;
const binaries = jobs.binaries;
const release = jobs.release;
const releaseSteps = release?.steps ?? [];
const binarySteps = binaries?.steps ?? [];
const step = (steps: Step[], name: string) => steps.find((candidate) => candidate.name === name);
const index = (steps: Step[], name: string) => steps.findIndex((candidate) => candidate.name === name);

let fixture: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-release-workflow-units-"));
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

function write(path: string, content: string): void {
  mkdirSync(dirname(join(fixture, path)), { recursive: true });
  writeFileSync(join(fixture, path), content);
}

function writeUnitRepository(): void {
  const members = [...PLATFORMS.map((platform) => `unit/npm/tool-${platform}`), "unit/npm/tool"];
  for (const member of members)
    write(`${member}/package.json`, JSON.stringify({ name: `@r5n/${member.split("/").at(-1)}` }));
  write(
    ".sisyphus/config.json",
    JSON.stringify({
      currentRelease: { packages: { "@r5n/tool": { newVersion: "1.0.0" } } },
      units: { tool: { members: members.map((member) => `${member}/package.json`), root: "unit" } },
    }),
  );
  write("unit/release.conf", `budget=${BUDGET}\n`);
  write("unit/scripts/build-release.sh", 'printf "%s" "binary for $(basename "$1")" > "$1"\n');
  chmodSync(join(fixture, "unit/scripts/build-release.sh"), EXECUTABLE_MODE);
}

async function buildBinary(platform: string, budget = BUDGET) {
  const summary = join(fixture, "summary.md");
  writeFileSync(summary, "");
  const result = await runProcess([...STEP_SHELL, step(binarySteps, BUILD_STEP)?.run ?? "exit 9"], {
    cwd: fixture,
    env: {
      ...process.env,
      BUDGET: String(budget),
      GITHUB_SHA: COMMIT,
      GITHUB_STEP_SUMMARY: summary,
      PLATFORM: platform,
      RUNNER_TEMP: join(fixture, "runner"),
      UNIT: "tool",
      UNIT_ROOT: "unit",
    },
  });
  return { ...result, summary: readFileSync(summary, "utf8") };
}

describe("the release plan job", () => {
  test("plans the released units from the release commit, read-only, under the release condition", () => {
    expect(plan?.["runs-on"]).toBe("ubuntu-latest");
    expect(plan?.if).toBe(RELEASE_CONDITION);
    expect(plan?.permissions).toEqual({ contents: "read" });
    expect(plan).not.toHaveProperty("environment");
    expect(plan?.outputs).toEqual(
      Object.fromEntries(
        ["binaries", "released", "units"].map((key) => [key, expression(`steps.plan.outputs.${key}`)]),
      ),
    );
    const checkout = plan?.steps.find((candidate) => candidate.uses?.startsWith("actions/checkout@"));
    expect(Object.keys(checkout?.with ?? {}).sort()).toEqual(["persist-credentials", "ref"]);
    expect(String(checkout?.with?.["persist-credentials"])).toBe("false");
    expect(checkout?.with?.ref).toBe(expression("github.sha"));
    expect(plan?.steps.some((candidate) => candidate.uses === "./tools/github/setup")).toBe(true);
    expect(step(plan?.steps ?? [], "Plan the release unit binaries")?.run).toBe(
      "bun tools/scripts/release-units.ts plan",
    );
  });
});

describe("the binaries job", () => {
  test("builds each planned binary on its own runner, read-only and outside the release environment", () => {
    expect(binaries?.needs).toBe("plan");
    expect(binaries?.if).toBe(RELEASED);
    expect(binaries?.strategy?.matrix).toEqual({ include: expression("fromJSON(needs.plan.outputs.binaries)") });
    expect(binaries?.["runs-on"]).toBe(expression("matrix.runner"));
    expect(binaries?.permissions).toEqual({ contents: "read" });
    expect(binaries).not.toHaveProperty("environment");
    const checkout = binarySteps.find((candidate) => candidate.uses?.startsWith("actions/checkout@"));
    expect(Object.keys(checkout?.with ?? {}).sort()).toEqual(["persist-credentials", "ref"]);
    expect(String(checkout?.with?.["persist-credentials"])).toBe("false");
    expect(checkout?.with?.ref).toBe(expression("github.sha"));
  });

  test("installs the unit's pinned Blood without the shared cache, fetches its dependencies, then tests, builds and uploads in order", () => {
    const blood = binarySteps.find((candidate) => candidate.uses === "./tools/github/blood");
    expect(blood?.with).toEqual({ cache: "false", package: `${expression("matrix.root")}/package.blood` });
    const scripts = ["test.sh", "launcher-test.sh", "build-release.sh"].map((script) =>
      binarySteps.findIndex((candidate) => candidate.run?.includes(`sh "$UNIT_ROOT/scripts/${script}"`)),
    );
    expect(scripts.every((position) => position >= 0)).toBe(true);
    expect([...scripts].sort((a, b) => a - b)).toEqual(scripts);
    const fetch = binarySteps.findIndex((candidate) => candidate.run === "~/.blood/bin/blood pkg fetch");
    expect(binarySteps[fetch]?.["working-directory"]).toBe(expression("matrix.root"));
    expect(fetch).toBeGreaterThan(binarySteps.indexOf(blood as Step));
    expect(fetch).toBeLessThan(scripts[0] ?? -1);
    const upload = binarySteps.at(-1);
    expect(upload?.uses?.startsWith("actions/upload-artifact@")).toBe(true);
    expect(upload?.with).toMatchObject({
      name: `${expression("matrix.unit")}-${expression("matrix.platform")}`,
      overwrite: true,
      path: `${expression("runner.temp")}/binary/${expression("matrix.unit")}-${expression("matrix.platform")}`,
    });
    for (const candidate of binarySteps) expect(candidate.run ?? "", candidate.name).not.toContain(EXPRESSION_OPENING);
  });

  test("gives the unit tests the Bun and npm that CI uses, and nothing else from the registry", () => {
    const tests = index(binarySteps, "Run the unit tests");
    const bun = index(binarySteps, "Install Bun for the unit tests");
    const npm = index(binarySteps, "Install npm 11 for the unit tests");
    expect(bun).toBeGreaterThan(0);
    expect(npm).toBeGreaterThan(0);
    expect(Math.max(bun, npm)).toBeLessThan(tests);

    const setup = setupAction.runs.steps.find((candidate) => candidate.uses?.startsWith("oven-sh/setup-bun@"));
    expect(binarySteps[bun]?.uses).toBe(setup?.uses ?? "");
    expect(binarySteps[bun]?.with).toEqual({ "bun-version": expression("env.BUN_VERSION"), "no-cache": true });
    expect(releaseWorkflow.env.BUN_VERSION).toBe(ciWorkflow.env.BUN_VERSION);

    const ciNpm = step(ciWorkflow.jobs.blood?.steps ?? [], "Install npm 11");
    expect(binarySteps[npm]?.run).toBe(ciNpm?.run ?? "");
    expect(binarySteps[npm]?.env).toEqual(ciNpm?.env ?? {});

    expect(binarySteps.some((candidate) => candidate.uses === "./tools/github/setup")).toBe(false);
    for (const candidate of binarySteps) expect(candidate.run ?? "", candidate.name).not.toContain("bun install");
  });

  test("writes a sidecar that the release job's check accepts, and reports the size", async () => {
    writeUnitRepository();
    for (const platform of PLATFORMS) {
      const result = await buildBinary(platform);
      expect(result.exitCode, result.stderr).toBe(0);
      expect(result.summary).toContain(`| tool-${platform} | ${`binary for tool-${platform}`.length} | ${BUDGET} |`);
    }
    const binary = join(fixture, "runner/binary/tool-linux-x64/tool-linux-x64");
    const sidecar = JSON.parse(readFileSync(`${binary}.json`, "utf8"));
    expect(sidecar).toEqual({ sha: COMMIT, sha256: createHash("sha256").update(readFileSync(binary)).digest("hex") });

    const verified = await runProcess(
      ["bun", RELEASE_UNITS, "verify", join(fixture, "runner/binary"), join(fixture, "binaries"), COMMIT],
      { cwd: fixture },
    );
    expect(verified.exitCode, verified.stdout).toBe(0);
    expect(readFileSync(join(fixture, "binaries/tool-darwin-arm64"), "utf8")).toBe("binary for tool-darwin-arm64");
  });

  test("fails a binary over its budget before it writes a sidecar", async () => {
    writeUnitRepository();
    const result = await buildBinary("linux-x64", 1);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      `::error title=Binary size::tool-linux-x64 is ${"binary for tool-linux-x64".length} bytes, over its budget of 1 bytes`,
    );
    expect(() => readFileSync(join(fixture, "runner/binary/tool-linux-x64/tool-linux-x64.json"))).toThrow();
  });
});

describe("the release job", () => {
  test("can use the binaries for as long as the release state, through a 30-day approval wait or re-run", () => {
    const binariesRetention = step(binarySteps, "Upload the release binary")?.with?.["retention-days"];
    const stateRetention = step(releaseSteps, "Save release state")?.with?.["retention-days"];
    expect(Number(binariesRetention)).toBeGreaterThanOrEqual(LONGEST_RUN_DAYS);
    expect(binariesRetention).toBe(stateRetention);
  });

  test("waits for the plan and the binaries, and runs when every binary was built or none was needed", () => {
    expect(release?.needs).toEqual(["release-source", "plan", "binaries"]);
    expect(release?.if).toBe(
      [
        "!cancelled()",
        RELEASE_CONDITION,
        "needs.release-source.result == 'success'",
        "needs.plan.result == 'success'",
        "(needs.binaries.result == 'success' || needs.binaries.result == 'skipped')",
      ].join(" && "),
    );
    expect(release?.environment).toBe("release");
  });

  test("checks the downloaded binaries against the release commit and hands them to the unchanged publish step", () => {
    const download = step(releaseSteps, "Download the release unit binaries");
    const check = step(releaseSteps, "Check the release unit binaries");
    expect(download?.if).toBe(RELEASED);
    expect(download?.uses?.startsWith("actions/download-artifact@")).toBe(true);
    expect(download?.with).toEqual({ path: `${expression("runner.temp")}/release-artifacts` });
    expect(check?.if).toBe(RELEASED);
    expect(check?.run?.split("\n").filter(Boolean)).toEqual([
      'bun tools/scripts/release-units.ts verify "$RUNNER_TEMP/release-artifacts" "$RUNNER_TEMP/binaries" "$GITHUB_SHA"',
      'echo "SIS_PREBUILT_DIR=$RUNNER_TEMP/binaries" >> "$GITHUB_ENV"',
    ]);
    const publish = index(releaseSteps, "Publish the prepared release");
    expect(index(releaseSteps, "Test before release")).toBeLessThan(
      index(releaseSteps, "Download the release unit binaries"),
    );
    expect(index(releaseSteps, "Download the release unit binaries")).toBeLessThan(
      index(releaseSteps, "Check the release unit binaries"),
    );
    expect(index(releaseSteps, "Check the release unit binaries")).toBeLessThan(publish);
    const run = releaseSteps[publish]?.run ?? "";
    expect(run).toContain("bun sis roll --resume --json");
    expect(run).toContain("bun sis roll --publish-only --json --yes");
  });
});

describe("the Blood action's inputs", () => {
  test("reads the toolchain from the Blood file it is given, or from the workspace above a package that pins none, and skips the cache when asked", async () => {
    expect(bloodAction.inputs.package?.default).toBe("workspace.blood");
    expect(bloodAction.inputs.cache?.default).toBe("true");
    const cache = bloodAction.runs.steps.find((candidate) => candidate.uses?.startsWith("actions/cache@"));
    expect(cache?.if).toBe("inputs.cache == 'true'");
    const pin = step(bloodAction.runs.steps, "Read the pinned Blood version");
    expect(pin?.env).toEqual({ BLOOD_PACKAGE: expression("inputs.package") });

    write("unit/package.blood", 'Package {\n    toolchain: "9.8.7"\n}\n');
    write("output", "");
    const env = { ...process.env, BLOOD_PACKAGE: "unit/package.blood", GITHUB_OUTPUT: join(fixture, "output") };
    const result = await runProcess([...STEP_SHELL, pin?.run ?? "exit 9"], { cwd: fixture, env });
    expect(result.exitCode, result.stderr).toBe(0);
    expect(readFileSync(join(fixture, "output"), "utf8")).toBe("version=9.8.7\n");

    const missing = await runProcess([...STEP_SHELL, pin?.run ?? "exit 9"], {
      cwd: fixture,
      env: { ...env, BLOOD_PACKAGE: "output" },
    });
    expect(missing.exitCode).toBe(1);
    expect(missing.stdout).toContain("::error::output pins no toolchain");

    write("workspace.blood", 'Workspace {\n    members: ["member"]\n    toolchain: "6.5.4"\n}\n');
    write("member/package.blood", 'Package {\n    name: "member"\n}\n');
    for (const file of ["workspace.blood", "member/package.blood"]) {
      write("output", "");
      const pinned = await runProcess([...STEP_SHELL, pin?.run ?? "exit 9"], {
        cwd: fixture,
        env: { ...env, BLOOD_PACKAGE: file },
      });
      expect(pinned.exitCode, pinned.stderr).toBe(0);
      expect(readFileSync(join(fixture, "output"), "utf8")).toBe("version=6.5.4\n");
    }
  });
});
