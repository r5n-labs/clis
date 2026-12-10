import { existsSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { compareStrings } from "../domain/compare";
import { matchesAny } from "../domain/glob";
import { availablePacks } from "../domain/packs";
import type { AriConfig, CheckEvidence, Contract, GateKind, GateResult, Pack, Task } from "../domain/types";
import { describeCheck, runSpecs } from "./evidence";
import { evidenceProblems, reproducibleGates } from "./evidence-integrity";
import { currentGates, finishedGates } from "./finished-gates";
import { hashDifferences } from "./gates";
import { changedFilesSince, fileHashes, headCommit, resolveCommit, runGit } from "./repo";
import {
  ARI_DIRECTORY,
  CONTRACT_GLOB,
  isTaskId,
  listProjectPacks,
  outsideAri,
  RECORD_GLOB,
  readActive,
  readConfig,
  readRecord,
  recordFile,
  recordIds,
  stateDirectory,
  listTasks as storedTasks,
} from "./store";
import { taskChanges } from "./task-changes";
import { statusAt, type TaskCommits, taskCommits } from "./task-history";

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

type Verifier = {
  root: string;
  config: AriConfig;
  packs: Pack[];
  mode: VerifyMode["kind"];
  target: string | null;
  commits: ReadonlyMap<string, TaskCommits | null>;
};
type GateOutcome = { current: boolean; details: string[] };

const NUL = "\0";
const HEAD = "HEAD";
const DONE = "done";
const TASK_FILES = [RECORD_GLOB, CONTRACT_GLOB];
const INVALID_STATUS = "invalid";
const INVARIANT_NAME = /^invariants\[(\d+)\]$/;

export async function verify(root: string, mode: VerifyMode): Promise<VerifyReport> {
  const ref = mode.kind === "base" ? mode.ref : null;
  if (!existsSync(join(root, ARI_DIRECTORY))) return { failed: [], mode: mode.kind, ref, tasks: [] };
  const config = readConfig(root);
  await headCommit(root);
  const listing = storedTasks(root, config);
  const packs = availablePacks(listProjectPacks(root));
  const target = mode.kind === "base" ? await resolveCommit(root, mode.ref) : null;
  const byId = new Map(listing.tasks.map((task) => [task.contract.id, task]));
  const invalid = new Map(listing.invalid.map((task) => [task.id, task]));
  const ids = await selectedIds(root, mode, target, byId);
  const commits = new Map<string, TaskCommits | null>();
  for (const id of ids) {
    const task = byId.get(id);
    if (task !== undefined) commits.set(id, await taskCommits(root, task.record));
  }
  const verifier: Verifier = { commits, config, mode: mode.kind, packs, root, target };

  const tasks: TaskVerification[] = [];
  for (const id of ids) {
    const task = byId.get(id);
    if (task !== undefined) {
      tasks.push(await verifyTask(verifier, task));
      continue;
    }
    const problem = invalid.get(id)?.problem ?? orphanProblem(root, id);
    if (problem === null) continue;
    tasks.push({ gates: [], ok: false, problems: [problem], stage: null, status: INVALID_STATUS, task: id });
  }
  return { failed: tasks.filter((task) => !task.ok).map((task) => task.task), mode: mode.kind, ref, tasks };
}

async function selectedIds(
  root: string,
  mode: VerifyMode,
  target: string | null,
  readable: ReadonlyMap<string, Task>,
): Promise<string[]> {
  const base = target ?? HEAD;
  const isDone = async (id: string): Promise<boolean> =>
    (readable.get(id)?.record.status ?? (await recordedStatus(root, id, base))) === DONE;
  switch (mode.kind) {
    case "all":
      return filterAsync(recordIds(root), isDone);
    case "base": {
      const args = ["diff", "--name-only", "--no-renames", "-z", base, HEAD, "--", ...TASK_FILES];
      const changed = (await runGit(root, args)).stdout.split(NUL);
      const records = new Set(idsOf(changed, RECORD_GLOB));
      return filterAsync(idsOf(changed, ...TASK_FILES), async (id) => records.has(id) || isDone(id));
    }
    case "local": {
      const active = readActive(await stateDirectory(root))?.task;
      const changed = await filterAsync(idsOf(await changedFilesSince(root, HEAD), ...TASK_FILES), isDone);
      return [...new Set([...(active === undefined ? [] : [active]), ...changed])];
    }
  }
}

async function recordedStatus(root: string, id: string, base: string): Promise<unknown> {
  if (!existsSync(join(root, recordFile(id)))) return statusAt(root, base, id);
  try {
    return readRecord(root, id).status;
  } catch (error) {
    if (error instanceof Exit) return DONE;
    throw error;
  }
}

function orphanProblem(root: string, id: string): string | null {
  const file = recordFile(id);
  return existsSync(join(root, file)) ? `${file} has a record but no contract` : null;
}

function idsOf(paths: readonly string[], ...globs: string[]): string[] {
  const ids = paths.filter((path) => matchesAny(path, globs)).map((path) => basename(path, extname(path)));
  return [...new Set(ids)].filter(isTaskId).sort(compareStrings);
}

async function filterAsync(ids: readonly string[], keep: (id: string) => Promise<boolean>): Promise<string[]> {
  const kept: string[] = [];
  for (const id of ids) if (await keep(id)) kept.push(id);
  return kept;
}

async function verifyTask(verifier: Verifier, task: Task): Promise<TaskVerification> {
  const { record } = task;
  const evidence = record.evidence.at(-1);
  const summary = { status: record.status, task: task.contract.id };
  if (evidence === undefined) {
    const problems = record.status === DONE ? ["the task is done but has no stage evidence"] : [];
    return { ...summary, gates: [], ok: problems.length === 0, problems, stage: null };
  }
  const { root } = verifier;
  const reference =
    verifier.mode === "all"
      ? await finishedGates(root, task, verifier, commitsOf(verifier, task)?.finished ?? null)
      : currentGates(verifier, task);
  const problems = evidenceProblems(root, task, reference);
  const gates: GateVerification[] = [];
  for (const gate of reproducibleGates(task, reference)) {
    const outcome = await reproduce(verifier, task, gate);
    if (outcome === null) continue;
    const ok = outcome.current === gate.ok && outcome.details.length === 0;
    gates.push({ current: outcome.current, details: outcome.details, gate: gate.gate, ok, recorded: gate.ok });
  }
  const ok = problems.length === 0 && gates.every((gate) => gate.ok);
  return { ...summary, gates, ok, problems, stage: evidence.stage };
}

function commitsOf(verifier: Verifier, task: Task): TaskCommits | null {
  return verifier.commits.get(task.contract.id) ?? null;
}

async function reproduce(verifier: Verifier, task: Task, recorded: GateResult): Promise<GateOutcome | null> {
  switch (recorded.gate) {
    case "checks":
    case "invariants": {
      const checks = reproducibleChecks(task, recorded.checks);
      return checks.length === 0 ? null : rerun(verifier, task, recorded.gate, checks);
    }
    case "locked":
      return locked(verifier, task);
    case "scope":
      return scope(verifier, task);
    default:
      return null;
  }
}

function reproducibleChecks(task: Task, checks: readonly CheckEvidence[]): CheckEvidence[] {
  if (task.record.status === "done") return [...checks];
  return checks.filter((check) => check.expect === "pass");
}

async function rerun(
  verifier: Verifier,
  task: Task,
  kind: "checks" | "invariants",
  recorded: readonly CheckEvidence[],
): Promise<GateOutcome> {
  const details: string[] = [];
  let current = true;
  for (const check of recorded) {
    const run = contractCommand(task.contract, kind, check.name);
    if (run === null) continue;
    const spec = { name: check.name, run, timeoutSeconds: timeoutOf(verifier, task, check.name) };
    const [now] = await runSpecs([spec], check.expect, verifier.root);
    if (now === undefined) continue;
    current &&= now.ok;
    if (now.ok === check.ok) continue;
    details.push(now.ok ? `${check.name} now meets its expectation (${check.expect})` : describeCheck(now));
  }
  return { current, details };
}

function contractCommand(contract: Contract, kind: "checks" | "invariants", name: string): string | null {
  if (kind === "checks") return contract.checks.find((check) => check.name === name)?.run ?? null;
  const index = INVARIANT_NAME.exec(name)?.[1];
  return index === undefined ? null : (contract.invariants[Number(index)] ?? null);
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
  const { commits, root, target } = verifier;
  const otherFinishes = [...commits].flatMap(([id, found]) =>
    found === null || id === task.contract.id ? [] : [found.finished],
  );
  const changes = await taskChanges({
    commits: commitsOf(verifier, task),
    otherFinishes,
    record: task.record,
    root,
    target,
  });
  if (changes.problem !== null) return { current: false, details: [changes.problem] };
  const outside = outsideAri(changes.files).filter((path) => !matchesAny(path, task.contract.scope));
  return { current: outside.length === 0, details: outside.map((path) => `outside the scope: ${path}`) };
}
