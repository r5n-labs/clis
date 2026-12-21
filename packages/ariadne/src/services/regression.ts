import { copyFileSync, mkdirSync, readlinkSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { matchesAny } from "../domain/glob";
import type { AriConfig, CheckEvidence, Contract, GateResult } from "../domain/types";
import { withBaseWorktree } from "./base-worktree";
import {
  type CommandProgress,
  type CommandSpec,
  failingChecks,
  gateResult,
  plural,
  runConfigSpecs,
  runSpecs,
} from "./evidence";
import { entryAt, throughLink } from "./paths";
import { outsideAri } from "./store";

export type RegressionInput = {
  root: string;
  contract: Contract;
  config: AriConfig;
  base: string;
  changedFiles: readonly string[];
  progress?: CommandProgress;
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
  const onHead = await runSpecs(checks, "pass", input.root, input.progress);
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
  const { progress } = input;
  const setupCommands = setupSpecs(input.config);
  const setup =
    setupCommands.length === 0
      ? []
      : await runConfigSpecs(
          { config: input.config, root: input.root },
          "run regression.setup",
          setupCommands,
          "pass",
          directory,
          progress,
        );
  if (setup.some((evidence) => !evidence.ok)) return { checks: [], setup };
  const renamed = checks.map((check) => ({ ...check, name: `${check.name}${BASE_SUFFIX}` }));
  return { checks: await runSpecs(renamed, "fail", directory, progress), setup };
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
  const stats = throughLink(root, path) ? null : entryAt(source);
  if (stats === null) {
    removeFile(directory, path);
    return;
  }
  if (!stats.isFile() && !stats.isSymbolicLink()) return;
  makeParent(directory, path);
  rmSync(target, { force: true, recursive: true });
  if (stats.isFile()) copyFileSync(source, target);
  else symlinkSync(readlinkSync(source), target);
}

function removeFile(directory: string, path: string): void {
  const target = join(directory, path);
  if (throughLink(directory, path) || entryAt(target)?.isDirectory() !== false) return;
  rmSync(target, { force: true });
}

function makeParent(directory: string, path: string): void {
  const parent = dirname(path);
  if (parent === ".") return;
  makeParent(directory, parent);
  const target = join(directory, parent);
  const stats = entryAt(target);
  if (stats?.isDirectory()) return;
  if (stats !== null) rmSync(target, { force: true });
  mkdirSync(target);
}
