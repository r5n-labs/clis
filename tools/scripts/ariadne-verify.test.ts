import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runProcess } from "./test-support";
import {
  BASE_REPOSITORY,
  BLOOD_ACTION,
  EXECUTABLE_MODE,
  EXPRESSION_OPENING,
  expression,
  findStep,
  fixtureEnvironment,
  NPM_STEP,
  PULL_REQUEST_OR_DISPATCH_CONDITION,
  REFUSED_EXIT_CODE,
  readYaml,
  requireInside,
  runStep,
  SETUP_ACTION,
  type StepContext,
  scalarLeaves,
  shellGuard,
  type Workflow,
  type WorkflowStep,
} from "./workflow-steps";

type PreparedPullRequest = { base: string; checkout: string; context: StepContext; verifierDirectory: string };
type PullRequestOptions = { baseFiles?: Record<string, string>; steps?: string[]; verifier?: Record<string, string> };
type BaseOptions = { branch?: string; event: string; pullRequestBase?: string };

const ciWorkflow = readYaml(".github/workflows/ci.yml") as Workflow;
const ARI_VERIFY_JOB = "ari-verify";
const ariVerify = ciWorkflow.jobs[ARI_VERIFY_JOB];
const ariVerifySteps = ariVerify?.steps ?? [];
const pinnedCheckout =
  ciWorkflow.jobs.lint?.steps.find((step) => step.uses?.startsWith("actions/checkout@"))?.uses ?? "";
const RESOLVE_STEP = "Resolve the base commit";
const FETCH_STEP = "Fetch the base commit";
const EXTRACT_STEP = "Extract the base commit's source";
const BUILD_STEP = "Build the base commit's Ariadne";
const INSTALL_STEP = "Install the base commit's dependencies";
const VERIFY_STEP = "Verify the pull request's ari tasks";
const PULL_REQUEST_BASE_EXPRESSION = "github.event.pull_request.base.sha";
const BASE_SHA_EXPRESSION = "steps.base.outputs.sha";
const LANGUAGE_EXPRESSION = "steps.verifier.outputs.language";
const LANGUAGE_CONDITION = /^steps\.verifier\.outputs\.language == '(\w+)'$/;
const DEFAULT_BRANCH = "develop";
const TWO_LINE_BASE = `${"a".repeat(40)}\n${"b".repeat(40)}`;
const BASE_ERROR = "::error title=Ariadne Verify::no base commit";
const VERIFIER_DIRECTORY = "ari-base";
const VERIFIER_SOURCE = "packages/ariadne/src/cli.ts";
const VERIFIER_PROGRAM = "ariadne/.build/ari";
const BLOOD_MANIFEST = "ariadne/package.blood";
const BLOOD_WORKSPACE = "workspace.blood";
const BLOOD_INSTALLER = "tools/github/blood/install.sh";
const BASE_TOOLCHAIN = "0.0.7";
const PACKAGE_TOOLCHAIN = "0.0.8";
const HEAD_TOOLCHAIN = "0.0.9";
const BUILD_CALLS = "build-calls";
const BLOOD_PINS: { files: Record<string, string>; pin: string; toolchain: string }[] = [
  { files: {}, pin: "the workspace", toolchain: BASE_TOOLCHAIN },
  {
    files: { [BLOOD_MANIFEST]: `Package {\n    toolchain: "${PACKAGE_TOOLCHAIN}"\n}\n` },
    pin: "the package",
    toolchain: PACKAGE_TOOLCHAIN,
  },
];
const SHELL_VARIABLES = ["PWD", "OLDPWD", "SHLVL", "_", "__CF_USER_TEXT_ENCODING"];
const VERIFIER_REPORT = "verifier report ";
const RELATIVE_PRELOAD = 'preload = ["./preload.ts"]\n';
const BASE_INSTALL_ATTEMPTS = 3;
const GIT_IDENTITY = ["-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "commit.gpgsign=false"];
const BLOOD_FETCH_STEP = "Fetch the Blood dependencies";
const CI_ACTIONS = [
  BLOOD_ACTION,
  SETUP_ACTION,
  "actions/checkout",
  "actions/download-artifact",
  "actions/upload-artifact",
];
const stepIndex = (name: string) => ariVerifySteps.findIndex((step) => step.name === name);
let fixture: string;
let bin: string;

beforeEach(() => {
  fixture = mkdtempSync(join(tmpdir(), "r5n-ariadne-verify-"));
  bin = join(fixture, "bin");
  mkdirSync(bin);
});

afterEach(() => {
  rmSync(fixture, { force: true, recursive: true });
});

const runVerifyStep = (name: string, context: StepContext) => runStep(ariVerifySteps, name, context, fixture);

async function git(cwd: string, ...args: string[]): Promise<string> {
  const result = await runProcess(["git", ...GIT_IDENTITY, ...args], { cwd, env: fixtureEnvironment(fixture) });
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
  const result = await runVerifyStep(RESOLVE_STEP, {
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
  const env = fixtureEnvironment(fixture);
  return (await runProcess(["git", "cat-file", "-e", `${commit}^{commit}`], { cwd: repository, env })).exitCode === 0;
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

function standInCompiler(program: string[], calls: string): string[] {
  return [
    "#!/bin/sh",
    "set -e",
    ...shellGuard(fixture),
    "require_inside .",
    `echo "$(pwd -P): $*" >> '${calls}'`,
    '[ "$1" != "$BLOOD_FAILS_AT" ] || exit 1',
    'case "$*" in',
    '  "pkg fetch") exit 0 ;;',
    '  "build -o .build/ari") ;;',
    '  *) refuse "blood $*" ;;',
    "esac",
    "put_program .build/ari <<'PROGRAM'",
    ...program,
    "PROGRAM",
  ];
}

function standInBlood(source: string, toolchain: string): Record<string, string> {
  const calls = join(fixture, BUILD_CALLS);
  const program = [
    "#!/bin/sh",
    `printf '${VERIFIER_REPORT}{"argv":"%s","cwd":"%s","source":"${source}","trust":"%s"}\\n' "$*" "$(pwd -P)" "$ARI_TRUST_CONFIG"`,
    "exit $VERIFIER_EXIT_CODE",
  ];
  return {
    [BLOOD_INSTALLER]: [
      "set -e",
      ...shellGuard(fixture),
      'require_inside "$HOME"',
      `echo "${source} installs $BLOOD_VERSION in $HOME with the cache $BLOOD_CACHE_DIR" >> '${calls}'`,
      '[ -z "$GITHUB_PATH" ] || echo "$HOME/.blood/bin" >> "$GITHUB_PATH"',
      'mkdir "$HOME/.blood" "$HOME/.blood/bin"',
      "put_program \"$HOME/.blood/bin/blood\" <<'BLOOD'",
      ...standInCompiler(program, calls),
      "BLOOD",
      "",
    ].join("\n"),
    [BLOOD_MANIFEST]: 'Package {\n    version: "1.0.0"\n}\n',
    [BLOOD_WORKSPACE]: `Workspace {\n    toolchain: "${toolchain}"\n}\n`,
  };
}

function appliesTo(step: WorkflowStep | undefined, language: string): boolean {
  if (step?.if === undefined) return true;
  const wanted = LANGUAGE_CONDITION.exec(step.if)?.[1];
  if (wanted === undefined) throw new Error(`No test understands the condition '${step.if}'`);
  return wanted === language;
}

function verifierReport(output: string): Record<string, unknown> {
  const line = output.split("\n").find((entry) => entry.startsWith(VERIFIER_REPORT));
  if (line === undefined) throw new Error(`No verifier report in the step's output: ${output}`);
  return JSON.parse(line.slice(VERIFIER_REPORT.length));
}

function languageOutput(): string {
  const output = readFileSync(join(fixture, "step-output"), "utf8");
  return /^language=(.*)\n$/.exec(output)?.[1] ?? "";
}

async function preparedPullRequest(options: PullRequestOptions = {}): Promise<PreparedPullRequest> {
  const checkout = await newRepository(join(fixture, "checkout"));
  const runnerTemp = join(fixture, "runner-temp");
  mkdirSync(runnerTemp);
  const baseFiles = options.baseFiles ?? { "bunfig.toml": RELATIVE_PRELOAD };
  const verifier = options.verifier ?? { [VERIFIER_SOURCE]: standInVerifier("base") };
  const base = await commitFiles(checkout, { ...baseFiles, ...verifier }, "base");
  await commitFiles(
    checkout,
    {
      ".env": "PULL_REQUEST_DOTENV=loaded\n",
      "bunfig.toml": RELATIVE_PRELOAD,
      "preload.ts": 'Reflect.set(globalThis, "PULL_REQUEST_PRELOAD", "ran");\n',
      [VERIFIER_SOURCE]: standInVerifier("head"),
      ...standInBlood("head", HEAD_TOOLCHAIN),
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
      BLOOD_FAILS_AT: "",
      BUN_INSTALL_FAILURES: "0",
      BUN_INSTALLS: join(fixture, "installs"),
      GITHUB_OUTPUT: join(fixture, "step-output"),
      GITHUB_PATH: join(fixture, "added-path"),
      REAL_BUN: process.execPath,
      RUNNER_TEMP: runnerTemp,
    },
    expressions: { [BASE_SHA_EXPRESSION]: base, "runner.temp": runnerTemp },
  };
  for (const name of options.steps ?? [EXTRACT_STEP, BUILD_STEP, INSTALL_STEP]) {
    if (!appliesTo(findStep(ariVerifySteps, name), context.expressions[LANGUAGE_EXPRESSION] ?? "")) continue;
    const result = await runVerifyStep(name, context);
    expect(result.exitCode, `${name}: ${result.stderr}`).toBe(0);
    if (name === EXTRACT_STEP) context.expressions[LANGUAGE_EXPRESSION] = languageOutput();
  }
  return { base, checkout, context, verifierDirectory: join(runnerTemp, VERIFIER_DIRECTORY) };
}

describe("a place outside the fixture", () => {
  const probe = (run: string, env?: Record<string, string>) => [{ env, name: "probe", run }];
  const context = (): StepContext => ({ cwd: fixture, env: {}, expressions: {} });
  let outside: string;

  beforeEach(() => {
    outside = mkdtempSync(join(tmpdir(), "r5n-outside-"));
    symlinkSync(outside, join(fixture, "link"));
    symlinkSync(join(outside, "nothing"), join(fixture, "dangling"));
  });

  afterEach(() => {
    expect(readdirSync(outside)).toEqual([]);
    rmSync(outside, { force: true, recursive: true });
  });

  test("is refused by name, through a link and below one, and the fixture is not", () => {
    for (const path of ["home", "home/.blood/bin", "bin"]) requireInside(fixture, join(fixture, path));
    const refused = [
      homedir(),
      join(homedir(), ".blood/bin/blood"),
      outside,
      fixture,
      dirname(fixture),
      `${fixture}-other`,
      join(fixture, "..", "other"),
      join(fixture, "link"),
      join(fixture, "link/.blood"),
      join(fixture, "dangling"),
      join(fixture, "dangling/.blood"),
      "home",
      "",
    ];
    for (const path of refused) expect(() => requireInside(fixture, path), path).toThrow("A test must not reach");
    expect(() => requireInside(homedir(), join(homedir(), ".blood"))).toThrow("A test must not reach");
  });

  test("is never the home of a step, not even when the workflow names none", async () => {
    const shown = await runStep(probe('printf %s "$HOME"'), "probe", context(), fixture);
    expect(shown.stdout).toBe(join(fixture, "home"));
    for (const home of [homedir(), outside, join(fixture, "link")]) {
      const started = runStep(probe("true", { HOME: home }), "probe", context(), fixture);
      await expect(started, home).rejects.toThrow("A test must not reach");
    }
  });

  test("is refused by the stand-ins themselves", async () => {
    const guarded = (path: string) =>
      runProcess(["sh", "-c", [...shellGuard(fixture), 'require_inside "$1"', "echo allowed"].join("\n"), "sh", path], {
        cwd: fixture,
        env: fixtureEnvironment(fixture),
      });
    expect((await guarded(bin)).stdout).toBe("allowed\n");
    const link = join(fixture, "link");
    for (const path of [homedir(), outside, fixture, dirname(fixture), link, join(fixture, "nowhere"), ""]) {
      const result = await guarded(path);
      expect([result.exitCode, result.stdout], path).toEqual([REFUSED_EXIT_CODE, ""]);
    }
  });

  test("gets nothing through a link: the stand-ins replace it, and overwrite no file", async () => {
    const content = join(fixture, "content");
    writeFileSync(content, "new\n");
    const put = (path: string) =>
      runProcess(["sh", "-c", [...shellGuard(fixture), 'put_program "$1" < "$2"'].join("\n"), "sh", path, content], {
        cwd: fixture,
        env: fixtureEnvironment(fixture),
      });
    const taken = join(bin, "taken");
    writeFileSync(taken, "old");
    const { mode } = lstatSync(taken);
    for (const target of [taken, outside, join(outside, "nothing")]) {
      const program = join(bin, "program");
      symlinkSync(target, program);
      const result = await put(program);
      expect(result.exitCode, result.stderr).toBe(0);
      expect(lstatSync(program).isFile()).toBe(true);
      expect(readFileSync(program, "utf8")).toBe("new\n");
      rmSync(program);
    }
    symlinkSync(outside, join(bin, "directory"));
    for (const place of [join(bin, "directory/program"), taken]) {
      const result = await put(place);
      expect([result.exitCode, result.stderr.includes("refused: ")], place).toEqual([REFUSED_EXIT_CODE, true]);
    }
    expect([readFileSync(taken, "utf8"), lstatSync(taken).mode]).toEqual(["old", mode]);
  });

  test("reaches no process: nothing of the test's own environment is handed on but the guard of git's network", async () => {
    process.env.R5N_LEAK = "leaked";
    const shown = await runStep(probe("env"), "probe", context(), fixture);
    delete process.env.R5N_LEAK;
    const names = shown.stdout.split("\n").flatMap((line) => /^(\w+)=/.exec(line)?.[1] ?? []);
    const foreign = names.filter((name) => !name.startsWith("GIT_CONFIG_") && !SHELL_VARIABLES.includes(name));
    expect(foreign.sort()).toEqual(["HOME", "PATH", "TMPDIR"]);
  });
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

  test("runs on ubuntu-latest within a time limit, builds the base's Ariadne only and installs npm 11 as Linux Tests does", () => {
    expect(ariVerify?.["runs-on"]).toBe("ubuntu-latest");
    const timeout = ariVerify?.["timeout-minutes"];
    expect(Number.isInteger(timeout) && Number(timeout) > 0).toBe(true);
    const unbuilding = ariVerifySteps.filter((step) => step.name !== BUILD_STEP);
    const scripts = unbuilding.map((step) => (step.run ?? "").replaceAll(VERIFIER_PROGRAM, "<program>")).join("\n");
    expect(unbuilding.length).toBeGreaterThan(0);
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

  test("installs one Blood for the checks, the workspace's, and fetches its dependencies before it verifies", () => {
    const order = ["Setup workspace", "Install Blood", BLOOD_FETCH_STEP, VERIFY_STEP];
    expect(ariVerifySteps.map((step) => step.name ?? "").filter((name) => order.includes(name))).toEqual(order);
    expect(ariVerifySteps.filter((step) => step.uses === BLOOD_ACTION)).toEqual([
      { name: "Install Blood", uses: BLOOD_ACTION },
    ]);
    const fetch = findStep(ariVerifySteps, BLOOD_FETCH_STEP)?.run ?? "";
    expect(fetch).toContain("for member in sisyphus ariadne; do");
    expect(fetch).toContain('(cd "$member" && ~/.blood/bin/blood pkg fetch)');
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

  test("prepares the base commit before anything of the head runs, and verifies last", () => {
    const names = ariVerifySteps.map((step) => step.name ?? "");
    expect(ariVerifySteps[0]?.uses).toBe(pinnedCheckout);
    expect(names.slice(1, stepIndex("Checkout submodules"))).toEqual([
      RESOLVE_STEP,
      FETCH_STEP,
      EXTRACT_STEP,
      BUILD_STEP,
    ]);
    expect(stepIndex(INSTALL_STEP)).toBeGreaterThan(stepIndex("Setup workspace"));
    expect(names.at(-1)).toBe(VERIFY_STEP);
  });

  test("leaves out only the preparation of the other language, and never the verification", () => {
    expect(findStep(ariVerifySteps, EXTRACT_STEP)?.id).toBe("verifier");
    const conditions = ariVerifySteps
      .filter((step) => step.if !== undefined)
      .map((step) => [step.name ?? "", step.if ?? ""]);
    expect(conditions).toEqual([
      [BUILD_STEP, `${LANGUAGE_EXPRESSION} == 'blood'`],
      [INSTALL_STEP, `${LANGUAGE_EXPRESSION} == 'typescript'`],
    ]);
    expect(findStep(ariVerifySteps, VERIFY_STEP)?.env?.VERIFIER_LANGUAGE).toBe(expression(LANGUAGE_EXPRESSION));
    expect(scalarLeaves(ariVerify).filter(([path]) => path.endsWith("continue-on-error"))).toEqual([]);
  });

  test("starts the verifier from the base commit's source, never from the checkout", () => {
    const verify = findStep(ariVerifySteps, VERIFY_STEP);
    for (const verifier of [VERIFIER_SOURCE, VERIFIER_PROGRAM])
      expect(verify?.run).toContain(`"$RUNNER_TEMP/${VERIFIER_DIRECTORY}/${verifier}" ;;`);
    expect(verify?.["working-directory"]).toBeUndefined();
    expect(findStep(ariVerifySteps, INSTALL_STEP)?.["working-directory"]).toBe(
      `${expression("runner.temp")}/${VERIFIER_DIRECTORY}`,
    );
    expect(findStep(ariVerifySteps, BUILD_STEP)?.["working-directory"]).toBe(
      `${expression("runner.temp")}/${VERIFIER_DIRECTORY}/ariadne`,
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
    const result = await runVerifyStep(FETCH_STEP, {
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
      env: fixtureEnvironment(fixture),
    });
    expect(verifierReport(unguarded.stdout)).toMatchObject({ dotenv: "loaded", preload: "ran", source: "base" });
    const verify = await runVerifyStep(VERIFY_STEP, context);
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
    const verify = await runVerifyStep(VERIFY_STEP, context);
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
      const install = await runVerifyStep(INSTALL_STEP, {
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
    const result = await runVerifyStep(VERIFY_STEP, {
      ...context,
      env: { ...context.env, VERIFIER_EXIT_CODE: String(exitCode) },
    });
    expect(result.exitCode).toBe(exitCode);
    expect(verifierReport(result.stdout)).toMatchObject({ source: "base" });
  });

  test.each(BLOOD_PINS)(
    "builds a base commit in Blood with its own installer and the pin of $pin, in a home of its own",
    async (given) => {
      const { base, checkout, context, verifierDirectory } = await preparedPullRequest({
        verifier: { ...standInBlood("base", BASE_TOOLCHAIN), ...given.files },
      });
      const home = join(context.env.RUNNER_TEMP ?? "", "ari-base-home");
      const directory = join(realpathSync(verifierDirectory), "ariadne");
      expect(readFileSync(join(fixture, BUILD_CALLS), "utf8").split("\n")).toEqual([
        `base installs ${given.toolchain} in ${home} with the cache ${home}/cache`,
        `${directory}: pkg fetch`,
        `${directory}: build -o .build/ari`,
        "",
      ]);
      expect(existsSync(join(fixture, "installs"))).toBe(false);
      expect(existsSync(context.env.GITHUB_PATH ?? "")).toBe(false);
      const verify = await runVerifyStep(VERIFY_STEP, context);
      expect(verify.exitCode, verify.stderr).toBe(0);
      expect(verifierReport(verify.stdout)).toEqual({
        argv: `verify --base ${base}`,
        cwd: realpathSync(checkout),
        source: "base",
        trust: "1",
      });
      expect(await git(checkout, "status", "--porcelain", "--untracked-files=all")).toBe("");
    },
  );

  test.each([0, 1])("exits with the status %p of a verifier in Blood", async (exitCode) => {
    const { context } = await preparedPullRequest({ verifier: standInBlood("base", BASE_TOOLCHAIN) });
    const result = await runVerifyStep(VERIFY_STEP, {
      ...context,
      env: { ...context.env, VERIFIER_EXIT_CODE: String(exitCode) },
    });
    expect(result.exitCode).toBe(exitCode);
  });

  test.each(["pkg", "build"])("fails when 'blood %s' fails on the base commit", async (command) => {
    const { context } = await preparedPullRequest({
      steps: [EXTRACT_STEP],
      verifier: standInBlood("base", BASE_TOOLCHAIN),
    });
    const built = await runVerifyStep(BUILD_STEP, { ...context, env: { ...context.env, BLOOD_FAILS_AT: command } });
    expect(built.exitCode).not.toBe(0);
    expect((await runVerifyStep(VERIFY_STEP, context)).exitCode).not.toBe(0);
  });

  test("fails before it installs anything when the build's home does not lie below runner.temp", async () => {
    const { context } = await preparedPullRequest({
      steps: [EXTRACT_STEP],
      verifier: standInBlood("base", BASE_TOOLCHAIN),
    });
    const homeless = ariVerifySteps.map((step) => {
      const { HOME: _home, ...env } = step.env ?? {};
      return step.name === BUILD_STEP ? { ...step, env } : step;
    });
    const built = await runStep(homeless, BUILD_STEP, context, fixture);
    expect(built.exitCode).toBe(1);
    expect(built.stdout).toContain("::error title=Ariadne Verify::the home for the base commit's Blood");
    expect(existsSync(join(fixture, BUILD_CALLS))).toBe(false);
    expect(readdirSync(join(fixture, "home"))).toEqual([]);
  });

  test("verifies with the TypeScript Ariadne as long as the base commit has it", async () => {
    const { context } = await preparedPullRequest({
      verifier: { ...standInBlood("base", BASE_TOOLCHAIN), [VERIFIER_SOURCE]: standInVerifier("base") },
    });
    expect(context.expressions[LANGUAGE_EXPRESSION]).toBe("typescript");
    expect(existsSync(join(fixture, BUILD_CALLS))).toBe(false);
    const verify = await runVerifyStep(VERIFY_STEP, context);
    expect(verifierReport(verify.stdout)).toMatchObject({ preload: null, source: "base" });
  });

  test("fails with an annotation when the base commit holds no Ariadne, though the head does", async () => {
    const { base, context } = await preparedPullRequest({ steps: [], verifier: {} });
    const extracted = await runVerifyStep(EXTRACT_STEP, context);
    expect(extracted.exitCode).toBe(1);
    expect(extracted.stdout).toContain(`::error title=Ariadne Verify::the base commit ${base} holds no Ariadne`);
    expect(existsSync(context.env.GITHUB_OUTPUT ?? "")).toBe(false);
  });

  test.each(["", "rust"])("fails with an annotation when no step names a known language (%p)", async (language) => {
    const { context } = await preparedPullRequest();
    const result = await runVerifyStep(VERIFY_STEP, {
      ...context,
      expressions: { ...context.expressions, [LANGUAGE_EXPRESSION]: language },
    });
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("::error title=Ariadne Verify::no verifier for the language");
  });
});
