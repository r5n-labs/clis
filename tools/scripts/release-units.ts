import { createHash } from "node:crypto";
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export type ReleaseUnitPlan = {
  budget: number;
  launcher: string;
  platforms: string[];
  root: string;
  unit: string;
  version: string;
};
export type UnitBinaryJob = { budget: number; platform: string; root: string; runner: string; unit: string };

type UnitSettings = { members?: unknown; root?: unknown };
type SisyphusConfig = {
  currentRelease?: { packages?: Record<string, { newVersion?: unknown } | undefined> };
  units?: Record<string, UnitSettings>;
};
type Sidecar = { sha?: unknown; sha256?: unknown };

export const PLATFORM_RUNNERS: Readonly<Record<string, string>> = {
  "darwin-arm64": "macos-15",
  "linux-arm64": "ubuntu-24.04-arm",
  "linux-x64": "ubuntu-24.04",
};

const CONFIG_PATH = ".sisyphus/config.json";
const RELEASE_SETTINGS = "release.conf";
const BUDGET_LINE = /^budget=([1-9]\d*)$/m;
const EXECUTABLE_MODE = 0o755;
const FAILURE_EXIT_CODE = 1;
const USAGE_EXIT_CODE = 2;
const VERIFY_ARGUMENTS = 3;
const USAGE = [
  "usage: bun tools/scripts/release-units.ts plan",
  "       bun tools/scripts/release-units.ts verify <artifacts> <binaries> <commit>",
].join("\n");

export class ReleaseUnitsError extends Error {}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw new ReleaseUnitsError(`Cannot read ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function memberNames(repositoryRoot: string, unit: string, members: unknown): string[] {
  if (!Array.isArray(members) || members.length === 0)
    throw new ReleaseUnitsError(`Release unit ${unit} has no members`);
  return members.map((member) => {
    const manifest = typeof member === "string" ? (readJson(join(repositoryRoot, member)) as { name?: unknown }) : {};
    if (typeof manifest.name === "string") return manifest.name;
    throw new ReleaseUnitsError(`Release unit ${unit} member ${String(member)} has no package name`);
  });
}

function platformOf(unit: string, launcher: string, member: string): string {
  const platform = member.startsWith(`${launcher}-`) ? member.slice(launcher.length + 1) : "";
  if (PLATFORM_RUNNERS[platform]) return platform;
  const known = Object.keys(PLATFORM_RUNNERS).join(", ");
  throw new ReleaseUnitsError(
    `Release unit ${unit} member ${member} is not ${launcher}-<platform> for a platform with a runner (${known})`,
  );
}

function unitBudget(repositoryRoot: string, unit: string, root: string): number {
  const path = join(root, RELEASE_SETTINGS);
  const settings = existsSync(join(repositoryRoot, path)) ? readFileSync(join(repositoryRoot, path), "utf8") : "";
  const budget = BUDGET_LINE.exec(settings)?.[1];
  if (budget) return Number(budget);
  throw new ReleaseUnitsError(`Release unit ${unit} has no line budget=<bytes> in ${path}`);
}

export function planReleaseUnits(repositoryRoot: string): ReleaseUnitPlan[] {
  const config = readJson(join(repositoryRoot, CONFIG_PATH)) as SisyphusConfig;
  const released = config.currentRelease?.packages ?? {};

  return Object.entries(config.units ?? {}).flatMap(([unit, settings]) => {
    const names = memberNames(repositoryRoot, unit, settings.members);
    const launcher = names.at(-1) ?? "";
    const version = released[launcher]?.newVersion;
    if (typeof version !== "string") return [];
    if (typeof settings.root !== "string") throw new ReleaseUnitsError(`Release unit ${unit} has no root`);
    const platforms = names.slice(0, -1).map((member) => platformOf(unit, launcher, member));
    const budget = unitBudget(repositoryRoot, unit, settings.root);
    return [{ budget, launcher, platforms, root: settings.root, unit, version }];
  });
}

export function binaryJobs(plans: readonly ReleaseUnitPlan[]): UnitBinaryJob[] {
  return plans.flatMap(({ budget, platforms, root, unit }) =>
    platforms.map((platform) => ({ budget, platform, root, runner: PLATFORM_RUNNERS[platform] ?? "", unit })),
  );
}

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function readSidecar(path: string): Sidecar {
  const sidecar = readJson(path);
  if (typeof sidecar === "object" && sidecar !== null && !Array.isArray(sidecar)) return sidecar;
  throw new ReleaseUnitsError(`${path} is not a JSON object with sha and sha256`);
}

function checkBinary(artifacts: string, name: string, commit: string): string {
  const binary = join(artifacts, name, name);
  const sidecarPath = join(artifacts, name, `${name}.json`);
  if (!existsSync(binary) || !existsSync(sidecarPath)) {
    throw new ReleaseUnitsError(`the run has no artifact ${name} holding ${name} and ${name}.json`);
  }
  const sidecar = readSidecar(sidecarPath);
  if (sidecar.sha !== commit) {
    throw new ReleaseUnitsError(`built from ${String(sidecar.sha)}, not the release commit ${commit}`);
  }
  const digest = sha256(binary);
  if (sidecar.sha256 !== digest) {
    throw new ReleaseUnitsError(`SHA-256 ${digest} is not the sidecar's ${String(sidecar.sha256)}`);
  }
  return binary;
}

function collectBinary(artifacts: string, binaries: string, name: string, commit: string): string | undefined {
  try {
    copyFileSync(checkBinary(artifacts, name, commit), join(binaries, name));
    chmodSync(join(binaries, name), EXECUTABLE_MODE);
    return undefined;
  } catch (error) {
    if (!(error instanceof ReleaseUnitsError)) throw error;
    return `${name}: ${error.message}`;
  }
}

export function collectBinaries(
  plans: readonly ReleaseUnitPlan[],
  artifacts: string,
  binaries: string,
  commit: string,
): string[] {
  mkdirSync(binaries, { recursive: true });
  return plans.flatMap(({ platforms, unit }) =>
    platforms.flatMap((platform) => collectBinary(artifacts, binaries, `${unit}-${platform}`, commit) ?? []),
  );
}

function annotationText(problem: string): string {
  return problem.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function writeOutputs(outputs: Record<string, string>): void {
  const lines = Object.entries(outputs).map(([key, value]) => `${key}=${value}`);
  const path = process.env.GITHUB_OUTPUT;
  if (path) appendFileSync(path, `${lines.join("\n")}\n`);
  console.log(lines.join("\n"));
}

function run(argv: readonly string[], repositoryRoot: string): number {
  const [command, ...rest] = argv;
  if (command === "plan" && rest.length === 0) {
    const plans = planReleaseUnits(repositoryRoot);
    writeOutputs({
      binaries: JSON.stringify(binaryJobs(plans)),
      released: String(plans.length > 0),
      units: JSON.stringify(plans),
    });
    return 0;
  }

  const [artifacts, binaries, commit] = rest;
  if (command !== "verify" || rest.length !== VERIFY_ARGUMENTS || !artifacts || !binaries || !commit) {
    console.error(USAGE);
    return USAGE_EXIT_CODE;
  }
  const problems = collectBinaries(planReleaseUnits(repositoryRoot), artifacts, binaries, commit);
  for (const problem of problems) console.log(`::error title=Release unit binaries::${annotationText(problem)}`);
  return problems.length === 0 ? 0 : FAILURE_EXIT_CODE;
}

export function main(argv: readonly string[], repositoryRoot: string): number {
  try {
    return run(argv, repositoryRoot);
  } catch (error) {
    if (!(error instanceof ReleaseUnitsError)) throw error;
    console.error(error.message);
    return FAILURE_EXIT_CODE;
  }
}

if (import.meta.main) process.exit(main(process.argv.slice(2), process.cwd()));
