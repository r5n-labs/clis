import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const PLACEHOLDER_VERSION = "0.0.0";
export const BOOTSTRAP_TAG = "bootstrap";
export const TRUSTED_PUBLISHER = {
  environment: "release",
  owner: "r5n-labs",
  repository: "clis",
  workflow: "release.yml",
} as const;

const PACKAGE_NAME = /^@r5n\/[a-z0-9][a-z0-9-]*$/;
const NOT_FOUND = /\bE404\b/;
const VIEW_FIELDS = ["name", "description", "deprecated"] as const;
const VISIBILITY_POLL_MS = 2_000;
const VISIBILITY_TIMEOUT_MS = 300_000;
const INTERRUPTED_EXIT_CODE = 130;
const USAGE_EXIT_CODE = 2;
const DRY_RUN_FLAG = "--dry-run";
const USAGE = `usage: bun tools/scripts/npm-bootstrap-placeholder.ts <@r5n/name> [${DRY_RUN_FLAG}]`;

type NpmResult = { exitCode: number; output: string; stdout: string };
type PackageView = { deprecated?: unknown; description?: unknown };

export class BootstrapError extends Error {}

function placeholderDescription(name: string): string {
  return `Placeholder that reserves ${name} for trusted publishing; install a released version`;
}

export function placeholderManifest(name: string): Record<string, unknown> {
  return {
    description: placeholderDescription(name),
    license: "Apache-2.0",
    name,
    publishConfig: { access: "public" },
    repository: {
      type: "git",
      url: `git+https://github.com/${TRUSTED_PUBLISHER.owner}/${TRUSTED_PUBLISHER.repository}.git`,
    },
    version: PLACEHOLDER_VERSION,
  };
}

export function deprecationMessage(name: string): string {
  return `Placeholder for trusted publishing; install a released version of ${name}`;
}

export function trustedPublisherSettings(name: string): string {
  return [
    `Configure the trusted publisher of ${name} at https://www.npmjs.com/package/${name}/access:`,
    "  Publisher: GitHub Actions",
    `  Organization or user: ${TRUSTED_PUBLISHER.owner}`,
    `  Repository: ${TRUSTED_PUBLISHER.repository}`,
    `  Workflow filename: ${TRUSTED_PUBLISHER.workflow}`,
    `  Environment name: ${TRUSTED_PUBLISHER.environment}`,
    "or run, with npm 11.15 or later:",
    `  npm trust github ${name} --file ${TRUSTED_PUBLISHER.workflow} --repo ${TRUSTED_PUBLISHER.owner}/${TRUSTED_PUBLISHER.repository} --env ${TRUSTED_PUBLISHER.environment} --allow-publish`,
  ].join("\n");
}

async function captureNpm(args: readonly string[]): Promise<NpmResult> {
  const child = Bun.spawn(["npm", ...args], { stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}${stderr}`.trim(), stdout };
}

async function runNpmOnTerminal(args: readonly string[], cwd?: string): Promise<number> {
  return Bun.spawn(["npm", ...args], { cwd, stderr: "inherit", stdin: "inherit", stdout: "inherit" }).exited;
}

function npmFailure(command: string, exitCode: number): string {
  return exitCode === INTERRUPTED_EXIT_CODE
    ? `npm ${command} was interrupted`
    : `npm ${command} exited with code ${exitCode}; its own output above says why`;
}

function parseView(stdout: string): PackageView | undefined {
  try {
    const [view] = [JSON.parse(stdout)].flat();
    return Object(view);
  } catch {
    return undefined;
  }
}

async function viewPackage(spec: string): Promise<PackageView | undefined> {
  const result = await captureNpm(["view", spec, ...VIEW_FIELDS, "--json"]);
  if (result.exitCode !== 0 && NOT_FOUND.test(result.output)) return undefined;
  const view = result.exitCode === 0 ? parseView(result.stdout) : undefined;
  if (view) return view;
  const reason = result.output || npmFailure("view", result.exitCode);
  throw new BootstrapError(`Cannot tell whether ${spec} exists on the registry: ${reason}`);
}

async function hasUndeprecatedPlaceholder(name: string): Promise<boolean> {
  if (!(await viewPackage(name))) return false;
  const placeholder = await viewPackage(`${name}@${PLACEHOLDER_VERSION}`);
  if (placeholder?.description === placeholderDescription(name) && !placeholder.deprecated) return true;
  throw new BootstrapError(`${name} already exists on the registry; configure its trusted publisher instead`);
}

async function publishPlaceholder(name: string, dryRun: boolean): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), "npm-bootstrap-"));
  try {
    writeFileSync(join(directory, "package.json"), `${JSON.stringify(placeholderManifest(name), null, 2)}\n`);
    writeFileSync(join(directory, "README.md"), `# ${name}\n\n${deprecationMessage(name)}.\n`);
    const args = ["publish", "--tag", BOOTSTRAP_TAG, "--access", "public", "--ignore-scripts"];
    const exitCode = await runNpmOnTerminal(dryRun ? [...args, DRY_RUN_FLAG] : args, directory);
    if (exitCode !== 0) {
      throw new BootstrapError(`Publishing ${name}@${PLACEHOLDER_VERSION} failed: ${npmFailure("publish", exitCode)}`);
    }
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

async function waitUntilVisible(placeholder: string, name: string): Promise<void> {
  const deadline = Date.now() + VISIBILITY_TIMEOUT_MS;
  while (!(await viewPackage(placeholder))) {
    if (Date.now() >= deadline) {
      throw new BootstrapError(
        [
          `npm accepted ${placeholder} but does not show it yet; run this script again later to deprecate it`,
          trustedPublisherSettings(name),
        ].join("\n"),
      );
    }
    await Bun.sleep(VISIBILITY_POLL_MS);
  }
}

async function deprecatePlaceholder(name: string): Promise<void> {
  const args = ["deprecate", `${name}@${PLACEHOLDER_VERSION}`, deprecationMessage(name)];
  const exitCode = await runNpmOnTerminal(args);
  if (exitCode === 0) return;
  throw new BootstrapError(
    [
      `Deprecating ${name}@${PLACEHOLDER_VERSION} failed: ${npmFailure("deprecate", exitCode)}`,
      `The placeholder is published; run this script again, or deprecate it with: npm ${args.slice(0, -1).join(" ")} "${deprecationMessage(name)}"`,
      trustedPublisherSettings(name),
    ].join("\n"),
  );
}

export async function bootstrapPlaceholder(name: string, dryRun: boolean): Promise<void> {
  if (!PACKAGE_NAME.test(name)) throw new BootstrapError(`${name} is not an @r5n package name`);
  const published = await hasUndeprecatedPlaceholder(name);
  const placeholder = `${name}@${PLACEHOLDER_VERSION}`;
  if (published) {
    console.log(`${placeholder} is published but not deprecated${dryRun ? "; would deprecate it (dry run)" : ""}`);
  } else {
    console.log(`Publishing ${placeholder} under the ${BOOTSTRAP_TAG} dist-tag${dryRun ? " (dry run)" : ""}`);
    await publishPlaceholder(name, dryRun);
  }
  if (!dryRun) {
    if (!published) {
      console.log(`Waiting until npm shows ${placeholder}`);
      await waitUntilVisible(placeholder, name);
    }
    console.log(`Deprecating ${placeholder}`);
    await deprecatePlaceholder(name);
  }
  console.log(trustedPublisherSettings(name));
}

function outliveInterruptedNpm(): void {
  return;
}

async function main(argv: readonly string[]): Promise<number> {
  const names = argv.filter((arg) => arg !== DRY_RUN_FLAG);
  const [name] = names;
  if (!name || names.length !== 1 || name.startsWith("-")) {
    console.error(USAGE);
    return USAGE_EXIT_CODE;
  }
  process.on("SIGINT", outliveInterruptedNpm);
  try {
    await bootstrapPlaceholder(name, argv.includes(DRY_RUN_FLAG));
    return 0;
  } catch (error) {
    if (!(error instanceof BootstrapError)) throw error;
    console.error(error.message);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await main(process.argv.slice(2));
