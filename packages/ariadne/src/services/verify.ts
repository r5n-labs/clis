import { basename } from "node:path";
import { compareStrings } from "../domain/compare";
import { matchesAny } from "../domain/glob";
import type { AriConfig, CheckEvidence, GateKind, GateResult, StageEvidence, Task } from "../domain/types";
import { describeCheck, runSpecs } from "./evidence";
import { hashDifferences } from "./gates";
import { changedFilesSince, fileHashes, headCommit, resolveCommit, runGit } from "./repo";
import {
  outsideAri,
  RECORD_GLOB,
  readActive,
  readConfig,
  recordFile,
  stateDirectory,
  listTasks as storedTasks,
} from "./store";

export type VerifyMode = { kind: "base"; ref: string } | { kind: "all" } | { kind: "local" };
export type GateVerification = { gate: GateKind; recorded: boolean; current: boolean; ok: boolean; details: string[] };
export type TaskVerification = {
  task: string;
  status: string;
  stage: string | null;
  ok: boolean;
  gates: GateVerification[];
  problems: string[];
};
export type VerifyReport = {
  mode: VerifyMode["kind"];
  ref: string | null;
  tasks: TaskVerification[];
  failed: string[];
};

type Verifier = { root: string; config: AriConfig; dirtyRecords: Set<string> };
type GateOutcome = { current: boolean; details: string[] };

const SUCCESS = 0;
const VERIFY_MISSING = 1;
const NUL = "\0";
const LINE_BREAK = "\n";
const FATAL = 128;
const RECORD_EXTENSION = ".json";
const TASKS_PREFIX = ".ari/tasks/";
const INVALID_STATUS = "invalid";

export async function verify(root: string, mode: VerifyMode): Promise<VerifyReport> {
  const config = readConfig(root);
  await headCommit(root);
  const listing = storedTasks(root, config);
  const dirty = (await changedFilesSince(root, "HEAD")).filter((path) => matchesAny(path, [RECORD_GLOB]));
  const verifier: Verifier = { config, dirtyRecords: new Set(dirty), root };
  const byId = new Map(listing.tasks.map((task) => [task.contract.id, task]));
  const invalid = new Map(listing.invalid.map((task) => [task.id, task]));
  const ids = await selectedIds(root, mode, listing.tasks, dirty);

  const tasks: TaskVerification[] = [];
  for (const id of ids) {
    const task = byId.get(id);
    const broken = invalid.get(id);
    if (task !== undefined) tasks.push(await verifyTask(verifier, task));
    else if (broken !== undefined && mode.kind !== "all") {
      tasks.push({ gates: [], ok: false, problems: [broken.problem], stage: null, status: INVALID_STATUS, task: id });
    }
  }
  return {
    failed: tasks.filter((task) => !task.ok).map((task) => task.task),
    mode: mode.kind,
    ref: mode.kind === "base" ? mode.ref : null,
    tasks,
  };
}

async function selectedIds(
  root: string,
  mode: VerifyMode,
  tasks: readonly Task[],
  dirty: readonly string[],
): Promise<string[]> {
  switch (mode.kind) {
    case "all":
      return tasks.filter((task) => task.record.status === "done").map((task) => task.contract.id);
    case "base": {
      const commit = await resolveCommit(root, mode.ref);
      const diff = await runGit(root, ["diff", "--name-only", "--no-renames", "-z", commit, "HEAD", "--", RECORD_GLOB]);
      return recordIds(diff.stdout.split(NUL));
    }
    case "local": {
      const active = readActive(await stateDirectory(root))?.task;
      const done = new Set(tasks.filter((task) => task.record.status === "done").map((task) => task.contract.id));
      const changed = recordIds(dirty).filter((id) => done.has(id));
      return [...new Set([...(active === undefined ? [] : [active]), ...changed])];
    }
  }
}

function recordIds(paths: readonly string[]): string[] {
  return paths
    .filter(
      (path) =>
        path.startsWith(TASKS_PREFIX) &&
        path.endsWith(RECORD_EXTENSION) &&
        !path.slice(TASKS_PREFIX.length).includes("/"),
    )
    .map((path) => basename(path, RECORD_EXTENSION))
    .sort(compareStrings);
}

async function verifyTask(verifier: Verifier, task: Task): Promise<TaskVerification> {
  const { record } = task;
  const evidence = record.evidence.at(-1);
  const summary = { status: record.status, task: task.contract.id };
  if (evidence === undefined) {
    const problems = record.status === "done" ? ["the task is done but has no stage evidence"] : [];
    return { ...summary, gates: [], ok: problems.length === 0, problems, stage: null };
  }
  const gates: GateVerification[] = [];
  for (const gate of evidence.gates) {
    const outcome = await reproduce(verifier, task, gate);
    if (outcome === null) continue;
    const ok = outcome.current === gate.ok && outcome.details.length === 0;
    gates.push({ current: outcome.current, details: outcome.details, gate: gate.gate, ok, recorded: gate.ok });
  }
  return { ...summary, gates, ok: gates.every((gate) => gate.ok), problems: [], stage: evidence.stage };
}

async function reproduce(verifier: Verifier, task: Task, recorded: GateResult): Promise<GateOutcome | null> {
  switch (recorded.gate) {
    case "checks":
    case "invariants":
      return rerun(verifier, task, recorded.checks);
    case "locked":
      return locked(verifier, task);
    case "scope":
      return scope(verifier, task);
    default:
      return null;
  }
}

async function rerun(verifier: Verifier, task: Task, recorded: readonly CheckEvidence[]): Promise<GateOutcome> {
  const details: string[] = [];
  let current = true;
  for (const check of recorded) {
    const spec = { name: check.name, run: check.command, timeoutSeconds: timeoutOf(verifier, task, check.name) };
    const [now] = await runSpecs([spec], check.expect, verifier.root);
    if (now === undefined) continue;
    current &&= now.ok;
    if (now.ok === check.ok) continue;
    details.push(now.ok ? `${check.name} now meets its expectation (${check.expect})` : describeCheck(now));
  }
  return { current, details };
}

function timeoutOf(verifier: Verifier, task: Task, name: string): number {
  const check = task.contract.checks.find((candidate) => candidate.name === name);
  return check?.timeoutSeconds ?? verifier.config.checkTimeoutSeconds;
}

async function locked(verifier: Verifier, task: Task): Promise<GateOutcome> {
  const current = await fileHashes(verifier.root, task.contract.lock);
  const differences = hashDifferences(task.record.lockHashes, current);
  return { current: differences.length === 0, details: differences };
}

async function scope(verifier: Verifier, task: Task): Promise<GateOutcome> {
  const { base } = task.record;
  if (base === null) return { current: false, details: ["the record has no base commit"] };
  if (!(await hasCommit(verifier.root, base))) {
    return { current: false, details: [`the base commit ${base} is not in this clone; fetch the full history`] };
  }
  const changed = outsideAri(await changedFiles(verifier, task, base));
  const outside = changed.filter((path) => !matchesAny(path, task.contract.scope));
  return { current: outside.length === 0, details: outside.map((path) => `outside the scope: ${path}`) };
}

async function changedFiles(verifier: Verifier, task: Task, base: string): Promise<string[]> {
  const file = recordFile(task.contract.id);
  const open = task.record.status !== "done" || verifier.dirtyRecords.has(file);
  if (open) return changedFilesSince(verifier.root, base);
  const finished = await finishingCommit(verifier.root, file, task.record.evidence.at(-1));
  if (finished === null) return changedFilesSince(verifier.root, base);
  const diff = await runGit(verifier.root, ["diff", "--name-only", "--no-renames", "-z", base, finished, "--"]);
  return diff.stdout.split(NUL).filter((path) => path.length > 0);
}

async function finishingCommit(
  root: string,
  file: string,
  evidence: StageEvidence | undefined,
): Promise<string | null> {
  if (evidence === undefined) return null;
  const log = await runGit(root, ["log", "--reverse", "--format=%H", "HEAD", "--", file]);
  const commits = log.stdout.split(LINE_BREAK).filter((commit) => commit.length > 0);
  for (const commit of commits) {
    const shown = await runGit(root, ["show", `${commit}:${file}`], { allowedExitCodes: [SUCCESS, FATAL] });
    if (shown.exitCode === SUCCESS && carriesEvidence(shown.stdout, evidence)) return commit;
  }
  return null;
}

function carriesEvidence(text: string, evidence: StageEvidence): boolean {
  const last = lastEvidence(text);
  return (
    last !== null && last.at === evidence.at && last.stage === evidence.stage && last.treeHash === evidence.treeHash
  );
}

function lastEvidence(text: string): Record<string, unknown> | null {
  try {
    const record: unknown = JSON.parse(text);
    const evidence = isObject(record) && Array.isArray(record.evidence) ? record.evidence.at(-1) : null;
    return isObject(evidence) ? evidence : null;
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function hasCommit(root: string, commit: string): Promise<boolean> {
  const result = await runGit(root, ["rev-parse", "--verify", "--quiet", "--end-of-options", `${commit}^{commit}`], {
    allowedExitCodes: [SUCCESS, VERIFY_MISSING],
  });
  return result.exitCode === SUCCESS;
}
