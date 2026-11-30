import { copyFileSync, lstatSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { matchesAny } from "../domain/glob";
import type { AriConfig, CheckEvidence, Contract, GateResult } from "../domain/types";
import { type CommandSpec, failingChecks, gateResult, plural, runSpecs } from "./evidence";
import { withBaseWorktree } from "./repo";
import { outsideAri } from "./store";

export type RegressionInput = {
  root: string;
  contract: Contract;
  config: AriConfig;
  base: string;
  changedFiles: readonly string[];
};

type BaseRun = { setup: CheckEvidence[]; checks: CheckEvidence[] };

const BASE_SUFFIX = "@base";
const SHORT_HASH_LENGTH = 12;

export async function evaluateRegression(input: RegressionInput): Promise<GateResult> {
  const checks = input.contract.checks.filter((check) => check.expect === "regression");
  if (checks.length === 0) return gateResult("regression", false, "the contract has no check with expect: regression");

  const short = input.base.slice(0, SHORT_HASH_LENGTH);
  const testFiles = outsideAri(input.changedFiles).filter((path) => matchesAny(path, input.config.testGlobs));
  const onBase = await withBaseWorktree(input.root, input.base, (directory) =>
    runOnBase(input, checks, testFiles, directory),
  );
  const onHead = await runSpecs(checks, "pass", input.root);
  const evidence = [...onBase.setup, ...onBase.checks, ...onHead];
  const setupFailed = onBase.setup.some((setup) => !setup.ok);
  const skipped = setupFailed ? [`regression checks did not run on ${short} because its setup failed`] : [];
  const details = [...failingChecks(evidence), ...skipped];
  const ok = details.length === 0;
  const summary = ok
    ? `every regression check fails on ${short} and passes on the working tree`
    : `${details.length} regression ${plural(details.length, "problem", "problems")} against ${short}`;
  return gateResult("regression", ok, summary, details, evidence);
}

async function runOnBase(
  input: RegressionInput,
  checks: readonly CommandSpec[],
  testFiles: readonly string[],
  directory: string,
): Promise<BaseRun> {
  for (const path of testFiles) applyFile(input.root, directory, path);
  const setup = await runSpecs(setupSpecs(input.config), "pass", directory);
  if (setup.some((evidence) => !evidence.ok)) return { checks: [], setup };
  const renamed = checks.map((check) => ({ ...check, name: `${check.name}${BASE_SUFFIX}` }));
  return { checks: await runSpecs(renamed, "fail", directory), setup };
}

function setupSpecs(config: AriConfig): CommandSpec[] {
  return config.regression.setup.map((run, index) => ({
    name: `setup[${index}]`,
    run,
    timeoutSeconds: config.checkTimeoutSeconds,
  }));
}

function applyFile(root: string, directory: string, path: string): void {
  const source = join(root, path);
  const target = join(directory, path);
  const stats = lstatSync(source, { throwIfNoEntry: false });
  if (stats === undefined) {
    rmSync(target, { force: true });
    return;
  }
  if (stats.isSymbolicLink()) {
    rmSync(target, { force: true, recursive: true });
    mkdirSync(dirname(target), { recursive: true });
    symlinkSync(readlinkSync(source), target);
    return;
  }
  if (!stats.isFile()) return;
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
}
