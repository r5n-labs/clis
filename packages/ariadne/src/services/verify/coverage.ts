import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import { compareStrings } from "../../domain/compare";
import { parseConfig } from "../../domain/config";
import { hashContract } from "../../domain/contract";
import { matchesAny } from "../../domain/glob";
import type { Contract, TaskRecord } from "../../domain/types";
import { isAriConfigPath, isAriStatePath } from "../ari-paths";
import { runGit } from "../repo";
import { CONFIG_PATH, RECORD_GLOB } from "../store";
import { type TaskWindow, taskWindow } from "../task-changes";
import { fileAt, isAncestor, type TaskCommits } from "../task-history";
import { type TaskHistory, taskHistory } from "./authority";
import {
  type CommitPath,
  commitPaths,
  type Merge,
  mergesOf,
  REMERGE_GIT,
  rangeRevisions,
  remergePaths,
  remergeSupport,
} from "./commit-paths";
import { DONE, hasRange, inRange, type RangedWindow, UNFINISHED, type VerifyContext } from "./context";
import { contractAt, type RecordVersion, recordAt, sameIncarnation, shortCommit } from "./record-history";
import { artifactsAt } from "./reference";
import { idsOf, startPositions, taskFilesAt } from "./selection";

export type UncoveredChange = CommitPath;
export type CoverageLabel = { command: string; ref: string | null };
export type Coverage = { uncovered: UncoveredChange[]; tasks: string[] };

type Policy = { command: string; label: string };
type Candidate = { commits: TaskCommits | null; history: TaskHistory; record: TaskRecord };
type Cover = { id: string; commits: ReadonlySet<string>; scope: readonly string[]; artifacts: readonly string[] };

const LINE_BREAK = "\n";
const NUL = "\0";
const WRITTEN_RECORDS_ARGS = ["log", "-m", "--full-history", "--no-renames", "--format=", "--name-only", "-z"];
const MERGE_PARENTS = 2;
const NO_COVERAGE: Coverage = { tasks: [], uncovered: [] };
const REF_CONFIG_INVALID = "VerifyRefConfigInvalid";
const OCTOPUS_MERGE = "VerifyOctopusMerge";
const GIT_TOO_OLD = "VerifyGitTooOld";

export const COVERAGE_REFUSALS: ReadonlySet<string> = new Set([REF_CONFIG_INVALID, OCTOPUS_MERGE, GIT_TOO_OLD]);

export async function coverage(
  context: VerifyContext,
  label: CoverageLabel,
  selected: ReadonlySet<string>,
): Promise<Coverage> {
  const { root, window } = context;
  if (!hasRange(window)) return NO_COVERAGE;
  const policy = { command: label.command, label: label.ref ?? shortCommit(window.fork) };
  if (!(await requiresTask(root, window.target, policy))) return NO_COVERAGE;
  const revisions = rangeRevisions(window);
  const merged = await mergeChanges(root, revisions, policy);
  const changes = [...(await commitPaths(root, revisions, "skip")), ...merged].filter(
    ({ path }) => !isAriConfigPath(path) && !isAriStatePath(path, []),
  );
  if (changes.length === 0) return NO_COVERAGE;
  const covers = await coversOf(context, window);
  const judged = changes.map((change) => ({ change, covering: covers.filter((cover) => covered(cover, change)) }));
  const uncovered = judged.filter(({ covering }) => covering.length === 0).map(({ change }) => change);
  const unseen = judged.flatMap(({ covering }) =>
    covering.some(({ id }) => selected.has(id)) ? [] : covering.map(({ id }) => id),
  );
  return { tasks: [...new Set(unseen)].sort(compareStrings), uncovered: await ordered(context, uncovered) };
}

async function requiresTask(root: string, target: string, { command, label }: Policy): Promise<boolean> {
  const text = await fileAt(root, target, CONFIG_PATH);
  if (text === null) return false;
  try {
    return parseConfig(JSON.parse(text)).requireTask;
  } catch (error) {
    if (!(error instanceof Exit) && !(error instanceof SyntaxError)) throw error;
    throw new Exit(
      `the configuration at ${label} cannot be read: ${error.message}`,
      `Fix ${CONFIG_PATH} at ${label}, or pass a ref whose configuration parses, then run '${command}' again`,
      FAILURE_EXIT_CODE,
      { cause: error, tag: REF_CONFIG_INVALID },
    );
  }
}

async function mergeChanges(root: string, revisions: readonly string[], policy: Policy): Promise<UncoveredChange[]> {
  const merges = await mergesOf(root, revisions);
  const octopus = merges.find(({ parents }) => parents.length > MERGE_PARENTS);
  if (octopus !== undefined) throw octopusMerge(octopus, policy);
  const [first] = merges;
  if (first === undefined) return [];
  const git = await remergeSupport(root);
  if (!git.supported) throw gitTooOld(git.version, first.commit, policy);
  const changes: UncoveredChange[] = [];
  for (const { commit } of merges) {
    for (const path of await remergePaths(root, commit)) changes.push({ commit, path });
  }
  return changes;
}

function octopusMerge({ commit, parents }: Merge, { command }: Policy): Exit {
  return new Exit(
    `merge ${shortCommit(commit)} joins ${parents.length} parents; git shows what a merge changed beyond the automatic merge only for two, so verify cannot tell which task covers it`,
    `Merge the branches one at a time, then run '${command}' again`,
    FAILURE_EXIT_CODE,
    { tag: OCTOPUS_MERGE },
  );
}

function gitTooOld(version: string, merge: string, { command, label }: Policy): Exit {
  return new Exit(
    `git ${version} cannot show what merge ${shortCommit(merge)} changed beyond the automatic merge; ari verify needs git ${REMERGE_GIT} or later while requireTask is true at ${label}`,
    `Install git ${REMERGE_GIT} or later, then run '${command}' again`,
    FAILURE_EXIT_CODE,
    { tag: GIT_TOO_OLD },
  );
}

async function coversOf(context: VerifyContext, window: RangedWindow): Promise<Cover[]> {
  const candidates = await candidatesOf(context, window);
  const covers: Cover[] = [];
  for (const candidate of candidates) {
    const others = candidates.flatMap(({ commits, record }) =>
      record.id === candidate.record.id || commits === null ? [] : [commits.finished],
    );
    const cover = await coverOf(context, candidate, others);
    if (cover !== null) covers.push(cover);
  }
  return covers;
}

async function candidatesOf(context: VerifyContext, window: RangedWindow): Promise<Candidate[]> {
  const { root } = context;
  const written = await writtenRecords(root, window);
  const candidates: Candidate[] = [];
  for (const id of idsOf(await taskFilesAt(root, window.head), RECORD_GLOB)) {
    const record = await recordAt(root, window.head, id);
    if (record === null || (record.status !== DONE && !UNFINISHED.has(record.status))) continue;
    if (record.status === DONE && !written.has(id)) continue;
    const history = await taskHistory(root, window, record);
    if (record.status !== DONE) {
      candidates.push({ commits: history.commits, history, record });
      continue;
    }
    const commits = await rangedCommits(root, window, history.versions, record);
    if (commits !== null) candidates.push({ commits, history, record });
  }
  return candidates;
}

async function rangedCommits(
  root: string,
  window: RangedWindow,
  versions: readonly RecordVersion[],
  record: TaskRecord,
): Promise<TaskCommits | null> {
  const own = versions.filter((version) => sameIncarnation(version.record, record));
  const finish = await rangedFinish(root, window, own, record);
  if (finish === null) return null;
  for (const version of own) {
    if (version.record.base === null || !(await isAncestor(root, version.commit, finish.commit))) continue;
    return { finished: finish.commit, started: version.commit };
  }
  return { finished: finish.commit, started: finish.commit };
}

async function rangedFinish(
  root: string,
  window: RangedWindow,
  own: readonly RecordVersion[],
  record: TaskRecord,
): Promise<RecordVersion | null> {
  for (const version of own) {
    if (version.record.status !== DONE || !inRange(window, version.commit)) continue;
    if (!(await doneInParent(root, version.commit, record))) return version;
  }
  return null;
}

async function doneInParent(root: string, commit: string, record: TaskRecord): Promise<boolean> {
  const parents = lines((await runGit(root, ["rev-parse", `${commit}^@`])).stdout);
  for (const parent of parents) {
    const stored = await recordAt(root, parent, record.id);
    if (stored?.status === DONE && sameIncarnation(stored, record)) return true;
  }
  return false;
}

async function writtenRecords(root: string, { fork, head }: RangedWindow): Promise<ReadonlySet<string>> {
  const log = await runGit(root, [...WRITTEN_RECORDS_ARGS, `${fork}..${head}`, "--", RECORD_GLOB]);
  const paths = log.stdout
    .split(NUL)
    .map((path) => (path.startsWith(LINE_BREAK) ? path.slice(LINE_BREAK.length) : path));
  return new Set(idsOf(paths, RECORD_GLOB));
}

async function coverOf(
  context: VerifyContext,
  { commits, history, record }: Candidate,
  otherFinishes: readonly string[],
): Promise<Cover | null> {
  const { root, window } = context;
  const contract = await authoritativeContract(context, history, record.id);
  if (contract === null) return null;
  const result = await taskWindow({
    commits,
    head: window.head,
    otherFinishes,
    record: { ...record, base: history.frozen.base },
    root,
    started: history.started?.commit ?? null,
    target: window.target,
    workingTree: false,
  });
  if (result.window === null) return null;
  return {
    artifacts: await artifactsAt(context, window.head, contract.pack, record.id),
    commits: await windowCommits(root, result.window),
    id: record.id,
    scope: contract.scope,
  };
}

async function authoritativeContract(
  context: VerifyContext,
  history: TaskHistory,
  id: string,
): Promise<Contract | null> {
  const { config, root, window } = context;
  const atHead = await contractAt(root, window.head, id, config);
  if (atHead?.contract && hashContract(atHead.text) === history.frozen.contractHash) return atHead.contract;
  if (history.authority === null) return null;
  return (await contractAt(root, history.authority.commit, id, config))?.contract ?? null;
}

async function windowCommits(root: string, { from, to, within }: TaskWindow): Promise<ReadonlySet<string>> {
  const excluded = within === null ? [from] : [from, within];
  const listed = await runGit(root, ["rev-list", to, "--not", ...excluded, "--"]);
  return new Set(lines(listed.stdout));
}

function covered(cover: Cover, { commit, path }: UncoveredChange): boolean {
  return cover.commits.has(commit) && (matchesAny(path, cover.scope) || cover.artifacts.includes(path));
}

async function ordered(context: VerifyContext, changes: UncoveredChange[]): Promise<UncoveredChange[]> {
  if (changes.length === 0) return changes;
  const positions = await startPositions(context.root, context.window);
  const position = (commit: string): number => positions.get(commit) ?? Number.MAX_SAFE_INTEGER;
  return changes.sort(
    (left, right) => position(left.commit) - position(right.commit) || compareStrings(left.path, right.path),
  );
}

function lines(output: string): string[] {
  return output.split(LINE_BREAK).filter((line) => line.length > 0);
}
