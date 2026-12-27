import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join } from "node:path";
import { runProcess } from "./test-support";

export type WorkflowStep = {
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
type RunDefaults = { run?: { shell?: string } };
type WorkflowJob = {
  defaults?: RunDefaults;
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
export type Workflow = {
  concurrency: { group: string; "cancel-in-progress"?: boolean };
  defaults?: RunDefaults;
  env: { BUN_VERSION: string };
  jobs: Record<string, WorkflowJob>;
  on: Record<string, unknown>;
  permissions?: Record<string, string>;
};
export type StepContext = { cwd: string; env: Record<string, string>; expressions: Record<string, string> };

export const BASE_REPOSITORY = "owner/project";
export const EXPRESSION_OPENING = "$" + "{{";
export const EXECUTABLE_MODE = 0o755;
export const REPOSITORY_ROOT = join(import.meta.dir, "../..");
export const SETUP_ACTION = "./tools/github/setup";
export const BLOOD_ACTION = "./tools/github/blood";
export const NPM_STEP = "Install npm 11";
export const PULL_REQUEST_OR_DISPATCH_CONDITION =
  "github.event_name == 'pull_request' || github.event_name == 'workflow_dispatch'";
export const REFUSED_EXIT_CODE = 97;
const SYSTEM_PATH = "/usr/bin:/bin";
const NETWORK_GUARD_VARIABLE = /^GIT_CONFIG_(COUNT|KEY_\d+|VALUE_\d+)$/;
const PLACE_VARIABLES = ["HOME", "TMPDIR", "BLOOD_CACHE_DIR", "GITHUB_OUTPUT", "GITHUB_PATH", "RUNNER_TEMP"];
const UNDECLARED_SHELL = ["bash", "-e", "-c"];
export const STEP_SHELL = ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"];
const DECLARED_SHELLS: Record<string, string[]> = { bash: STEP_SHELL };
const WORKFLOW_EXPRESSION = /\$\{\{\s*(.+?)\s*\}\}/g;
export const readYaml = (path: string) => Bun.YAML.parse(readFileSync(join(REPOSITORY_ROOT, path), "utf8"));
export const findStep = (steps: WorkflowStep[], name: string) => steps.find((step) => step.name === name);
export const expression = (body: string) => `\${{ ${body} }}`;

function resolveExpressions(text: string, values: Record<string, string>): string {
  return text.replace(WORKFLOW_EXPRESSION, (_match, body: string) => {
    const value = values[body];
    if (value === undefined) throw new Error(`No fixture value for the workflow expression '${body}' in '${text}'`);
    return value;
  });
}

export function scalarLeaves(value: unknown, path: string[] = []): [string, string][] {
  if (value === null || typeof value !== "object") return [[path.join("."), String(value)]];
  return Object.entries(value).flatMap(([key, child]) => scalarLeaves(child, [...path, key]));
}

function placeOf(path: string): string | undefined {
  if (!isAbsolute(path)) return undefined;
  const entry = lstatSync(path, { throwIfNoEntry: false });
  if (entry !== undefined) return existsSync(path) ? realpathSync(path) : undefined;
  const parent = placeOf(dirname(path));
  return parent === undefined ? undefined : join(parent, basename(path));
}

export function requireInside(fixture: string, path: string): void {
  const temporary = realpathSync(tmpdir());
  const root = placeOf(fixture);
  const place = placeOf(path);
  if (root?.startsWith(`${temporary}/`) && place?.startsWith(`${root}/`)) return;
  throw new Error(`A test must not reach '${path}', which lies outside its fixture ${fixture}`);
}

export function shellGuard(fixture: string): string[] {
  return [
    `refuse() { echo "refused: $1" >&2; exit ${REFUSED_EXIT_CODE}; }`,
    'require_inside() { case "$(CDPATH= cd -P -- "$1" 2>/dev/null && pwd -P)" in',
    `  '${realpathSync(fixture)}'/*) ;;`,
    '  *) refuse "$1" ;;',
    "esac; }",
    "set -C",
    "put_program() {",
    '  require_inside "$(dirname -- "$1")"',
    '  if [ -L "$1" ]; then rm -- "$1"; fi',
    '  cat > "$1" || refuse "$1"',
    '  chmod 755 "$1"',
    "}",
  ];
}

export function fixtureEnvironment(fixture: string): Record<string, string> {
  const [home, temporary] = [join(fixture, "home"), join(fixture, "tmp")];
  for (const directory of [home, temporary]) {
    requireInside(fixture, directory);
    mkdirSync(directory, { recursive: true });
  }
  const networkGuard = Object.entries(process.env).flatMap(([name, value]) =>
    NETWORK_GUARD_VARIABLE.test(name) && value !== undefined ? [[name, value]] : [],
  );
  return {
    ...Object.fromEntries(networkGuard),
    HOME: home,
    PATH: `${join(fixture, "bin")}:${SYSTEM_PATH}`,
    TMPDIR: temporary,
  };
}

export function shellOf(workflow: Workflow, job: string, step: WorkflowStep): string[] | undefined {
  const declared = step.shell ?? workflow.jobs[job]?.defaults?.run?.shell ?? workflow.defaults?.run?.shell;
  return declared === undefined ? UNDECLARED_SHELL : DECLARED_SHELLS[declared];
}

export async function runStep(steps: WorkflowStep[], name: string, context: StepContext, fixture: string) {
  const step = findStep(steps, name);
  if (!step?.run) throw new Error(`Missing step '${name}'`);
  const shell = step.shell === undefined ? STEP_SHELL : DECLARED_SHELLS[step.shell];
  if (shell === undefined) throw new Error(`Step '${name}' uses the shell '${step.shell}', which no test runs`);
  const resolve = (text: string) => resolveExpressions(text, context.expressions);
  const stepEnv = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => [key, resolve(value)]));
  const workingDirectory = step["working-directory"];
  const cwd = workingDirectory === undefined ? context.cwd : resolve(workingDirectory);
  const env: Record<string, string> = { ...fixtureEnvironment(fixture), ...context.env, ...stepEnv };
  for (const place of PLACE_VARIABLES) if (env[place] !== undefined) requireInside(fixture, env[place]);
  if (cwd !== fixture) requireInside(fixture, cwd);
  return await runProcess([...shell, resolve(step.run)], { cwd, env });
}
