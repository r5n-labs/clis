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
const USAGE_EXIT_CODE = 2;
const DRY_RUN_FLAG = "--dry-run";
const USAGE = `usage: bun tools/scripts/npm-bootstrap-placeholder.ts <@r5n/name> [${DRY_RUN_FLAG}]`;

type NpmResult = { exitCode: number; output: string };

export class BootstrapError extends Error {}

export function placeholderManifest(name: string): Record<string, unknown> {
  return {
    description: `Placeholder that reserves ${name} for trusted publishing; install a released version`,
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
  ].join("\n");
}

async function captureNpm(args: readonly string[]): Promise<NpmResult> {
  const child = Bun.spawn(["npm", ...args], { stderr: "pipe", stdin: "ignore", stdout: "pipe" });
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  return { exitCode, output: `${stdout}${stderr}`.trim() };
}

async function runNpmOnTerminal(args: readonly string[], cwd?: string): Promise<number> {
  return Bun.spawn(["npm", ...args], { cwd, stderr: "inherit", stdin: "inherit", stdout: "inherit" }).exited;
}

function npmFailure(command: string, exitCode: number): string {
  return `npm ${command} exited with code ${exitCode}; its own output above says why`;
}

async function assertUnpublished(name: string): Promise<void> {
  const view = await captureNpm(["view", name, "name", "--json"]);
  if (view.exitCode === 0) {
    throw new BootstrapError(`${name} already exists on the registry; configure its trusted publisher instead`);
  }
  if (!NOT_FOUND.test(view.output)) {
    throw new BootstrapError(`Cannot tell whether ${name} exists on the registry: ${view.output}`);
  }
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

async function deprecatePlaceholder(name: string): Promise<void> {
  const args = ["deprecate", `${name}@${PLACEHOLDER_VERSION}`, deprecationMessage(name)];
  const exitCode = await runNpmOnTerminal(args);
  if (exitCode === 0) return;
  throw new BootstrapError(
    [
      `Deprecating ${name}@${PLACEHOLDER_VERSION} failed: ${npmFailure("deprecate", exitCode)}`,
      `The placeholder is published; deprecate it with: npm ${args.slice(0, -1).join(" ")} "${deprecationMessage(name)}"`,
      trustedPublisherSettings(name),
    ].join("\n"),
  );
}

export async function bootstrapPlaceholder(name: string, dryRun: boolean): Promise<void> {
  if (!PACKAGE_NAME.test(name)) throw new BootstrapError(`${name} is not an @r5n package name`);
  await assertUnpublished(name);

  console.log(
    `Publishing ${name}@${PLACEHOLDER_VERSION} under the ${BOOTSTRAP_TAG} dist-tag${dryRun ? " (dry run)" : ""}`,
  );
  await publishPlaceholder(name, dryRun);
  if (!dryRun) {
    console.log(`Deprecating ${name}@${PLACEHOLDER_VERSION}`);
    await deprecatePlaceholder(name);
  }
  console.log(trustedPublisherSettings(name));
}

async function main(argv: readonly string[]): Promise<number> {
  const names = argv.filter((arg) => arg !== DRY_RUN_FLAG);
  const [name] = names;
  if (!name || names.length !== 1 || name.startsWith("-")) {
    console.error(USAGE);
    return USAGE_EXIT_CODE;
  }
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
