import { Exit, errorMessage } from "@r5n/cli-core";
import type { AriConfig } from "../../domain/types";
import { AGENTS_MD_TARGET } from "../install/planner";
import { detectInstallState, detectLegacyState } from "../install/state";
import type { InstallState } from "../install/types";
import { scopeBase } from "../integrations/scope";
import { localDirectory } from "../local-knowledge";
import { repositoryRoot } from "../repo";
import { AGENT_APPROVALS, checkAgentApprovals } from "./agent-approvals";
import { checkAgentBinaries } from "./agent-binaries";
import { checkAutoMemory } from "./auto-memory";
import { checkConfiguration, checkTrust } from "./configuration";
import { checkExecutable } from "./executable";
import { hiddenFix, hiddenText } from "./instructions";
import { coverageChecks, targetChecks } from "./integrations";
import { checkLeftovers } from "./leftovers";
import { legacyChecks } from "./legacy";
import { checkMemory } from "./memory";
import { checkLocalKnowledge, checkMemoryImport } from "./memory-import";
import { checkReceipts } from "./receipts";
import { countChecks, type DoctorCheck, type DoctorReport, type DoctorSkip, fail, pass, warn } from "./result";
import { runStateChecks } from "./run-state";
import { checkSigning } from "./signing";
import { checkSnapshots } from "./snapshots";
import { checkTasks } from "./tasks";
import { checkUpdate } from "./update";
import { checkUserSetup } from "./user-setup";

export type DoctorOptions = { cwd: string; version: string; environment?: NodeJS.ProcessEnv };

type Section = { checks: DoctorCheck[]; skipped: DoctorSkip[] };

const GIT = "git on PATH";
const MEMORY_IMPORT = "Claude Code memory import";
const INSTRUCTIONS = "Claude Code instructions";
const USER_SETUP = "user setup";
const CLAUDE_HOOKS = "hooks:claude";
const REPORT_COMMAND = "ari doctor --json";
const NOT_A_REPOSITORY = "not inside a git working tree";
const NO_GIT = "git is not on PATH";
const REPOSITORY_ONLY = [
  "configuration",
  "trust",
  "decision signing",
  "project integrations",
  "git hooks",
  "agent binaries",
  "tasks",
  "temporary files",
  "sleep",
  "knowledge size",
  "snapshots",
] as const;
const NEEDS_CONFIGURATION = [
  "trust",
  "decision signing",
  "agent binaries",
  "tasks",
  "sleep",
  "knowledge size",
  "snapshots",
] as const;

export async function runDoctor({ cwd, environment = process.env, version }: DoctorOptions): Promise<DoctorReport> {
  const git = Bun.which("git");
  const root = git === null ? null : await findRoot(cwd);
  const tools = [
    ...(await attempt("ari on PATH", async () => [await checkExecutable(version)])),
    git === null ? fail(GIT, "git is not on PATH, so ari cannot read any repository", "Install git") : pass(GIT, git),
    ...(await attempt("ari update", () => checkUpdate(version, environment))),
    ...(await attempt(AGENT_APPROVALS, () => [checkAgentApprovals()])),
  ];
  const section =
    root === null
      ? await outsideSection(cwd, git === null ? NO_GIT : NOT_A_REPOSITORY, environment)
      : await repositorySection(root, environment);
  const checks = [...tools, ...section.checks];
  const summary = countChecks(checks);
  return { checks, ok: summary.fail === 0, root, skipped: section.skipped, summary, version };
}

async function findRoot(cwd: string): Promise<string | null> {
  try {
    return await repositoryRoot(cwd);
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

async function outsideSection(cwd: string, reason: string, environment: NodeJS.ProcessEnv): Promise<Section> {
  const user = await scopeBase("user", cwd);
  const checks = [
    ...(await attempt("legacy integrations", () => legacyChecks(detectLegacyState(null)))),
    ...(await attempt("receipts", () => [checkReceipts([user])])),
    ...(await attempt(USER_SETUP, () => checkUserSetup(environment))),
  ];
  return { checks, skipped: REPOSITORY_ONLY.map((name) => ({ name, reason })) };
}

async function repositorySection(root: string, environment: NodeJS.ProcessEnv): Promise<Section> {
  const configuration = checkConfiguration(root);
  const { config } = configuration;
  const detected = await attempt("integrations", async () => {
    const state = await detectInstallState(root, config);
    return [
      ...targetChecks(state.targets),
      ...coverageChecks(state),
      ...(await attempt("Claude Code auto memory", () => autoMemoryChecks(state, environment))),
      ...instructionChecks(state),
      ...legacyChecks(state.legacy),
    ];
  });
  const scopes = await attempt("receipts", async () => [
    checkReceipts(await Promise.all([scopeBase("project", root), scopeBase("user", root)])),
  ]);
  const userSetup = await attempt(USER_SETUP, () => checkUserSetup(environment));
  const leftovers = await attempt("temporary files", async () => [await checkLeftovers(root)]);
  const dependent = config === null ? { first: [], last: [] } : await configured(root, config, environment);
  const skip = configuration.skipReason;
  return {
    checks: [
      configuration.check,
      ...dependent.first,
      ...detected,
      ...scopes,
      ...userSetup,
      ...dependent.last,
      ...leftovers,
    ],
    skipped: config === null && skip !== null ? NEEDS_CONFIGURATION.map((name) => ({ name, reason: skip })) : [],
  };
}

async function configured(
  root: string,
  config: AriConfig,
  environment: NodeJS.ProcessEnv,
): Promise<{ first: DoctorCheck[]; last: DoctorCheck[] }> {
  const trust = await attempt("trust", () => [checkTrust(root, config)]);
  const signing = await attempt("decision signing", async () => [await checkSigning(root, config)]);
  const first = [...trust, ...signing];
  const agents = await attempt("agent binaries", () => checkAgentBinaries(config));
  const tasks = await attempt("tasks", () => checkTasks(root, config));
  const memory = await attempt("sleep", async () => [
    ...(await checkMemory(root)),
    ...checkLocalKnowledge(await localDirectory(root), config.knowledge.maxBytes),
  ]);
  const imports = await attempt(MEMORY_IMPORT, () => checkMemoryImport(root, environment));
  const snapshots = await attempt("snapshots", async () => [await checkSnapshots(root)]);
  const runState = await attempt("run state", () => runStateChecks(root, config));
  return { first, last: [...agents, ...tasks, ...memory, ...imports, ...snapshots, ...runState] };
}

async function autoMemoryChecks(state: InstallState, environment: NodeJS.ProcessEnv): Promise<DoctorCheck[]> {
  if (!installed(state, CLAUDE_HOOKS)) return [];
  return [await checkAutoMemory(state.root, environment)];
}

function instructionChecks(state: InstallState): DoctorCheck[] {
  if (!installed(state, CLAUDE_HOOKS) || !installed(state, AGENTS_MD_TARGET)) return [];
  return state.instructions.map((hidden) => warn(INSTRUCTIONS, hiddenText(hidden), hiddenFix(hidden)));
}

function installed(state: InstallState, id: string): boolean {
  return state.targets.some((target) => target.id === id && target.status !== "missing");
}

async function attempt(name: string, run: () => DoctorCheck[] | Promise<DoctorCheck[]>): Promise<DoctorCheck[]> {
  try {
    return await run();
  } catch (error) {
    return [stopped(name, error)];
  }
}

function stopped(name: string, error: unknown): DoctorCheck {
  if (error instanceof Exit) {
    const how = error.hint === undefined || error.hint.length === 0 ? "Fix it by hand" : error.hint.replace(/\.$/, "");
    return fail(name, error.message, `${how}, then run 'ari doctor' again`);
  }
  return fail(name, `the check stopped unexpectedly: ${errorMessage(error)}`, REPORT_COMMAND);
}
