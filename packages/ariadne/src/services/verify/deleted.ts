import type { TaskRecord } from "../../domain/types";
import { runGit } from "../repo";
import { RECORD_GLOB } from "../store";
import type { TaskHistory } from "./authority";
import { DONE, inRange, type VerifyContext } from "./context";
import { incarnationOf, type RecordVersion, recordAt, recordVersions, shortCommit } from "./record-history";
import { idsOf, type WorkingRecord, workingRecord } from "./selection";

type Deletion = { commit: string; parents: string[]; ids: string[] };

const COMMIT_MARK = "\u0001";
const NUL = "\0";
const SPACE = " ";
const LINE_BREAK = /^\n/;
const DELETED_STATUS = "deleted";
const REPLACED_STATUS = "replaced";

export async function lostDoneTasks(
  context: VerifyContext,
  selected: readonly string[],
  histories: ReadonlyMap<string, TaskHistory>,
): Promise<Map<string, string[]>> {
  const problems = new Map<string, string[]>();
  const reported = new Set<string>();
  const add = (id: string, key: string, problem: string): void => {
    reported.add(key);
    problems.set(id, [...(problems.get(id) ?? []), problem]);
  };
  const currents = new Map<string, WorkingRecord>();
  const current = (id: string): WorkingRecord => {
    const known = currents.get(id) ?? workingRecord(context.root, id);
    currents.set(id, known);
    return known;
  };
  for (const deletion of context.window.ranged ? await deletions(context) : []) {
    for (const id of deletion.ids) {
      const { readable, record } = current(id);
      if (!readable) continue;
      for (const parent of deletion.parents) {
        const stored = await recordAt(context.root, parent, id);
        if (stored?.status !== DONE) continue;
        const key = keyOf(id, stored);
        if (reported.has(key) || isStillDone(record, stored)) continue;
        add(
          id,
          key,
          `the record of done task ${id} was deleted in ${shortCommit(deletion.commit)}; a done task stays in .ari/tasks`,
        );
      }
    }
  }
  for (const id of selected) {
    const { readable, record } = current(id);
    if (!readable) continue;
    const history = histories.get(id);
    const versions = history?.versions ?? (await recordVersions(context.root, id, context.window.head));
    const forkRecord = history === undefined ? await forkRecordOf(context, id) : history.forkRecord;
    for (const [key, finish] of finishedIncarnations(context, versions, forkRecord, id)) {
      if (reported.has(key) || isStillDone(record, finish.record)) continue;
      add(
        id,
        key,
        `task ${id} was done at ${shortCommit(finish.commit)} but is ${statusWord(record, finish.record)} now; a done task is final`,
      );
    }
  }
  return problems;
}

async function deletions(context: VerifyContext): Promise<Deletion[]> {
  const { fork, head } = context.window;
  const range = fork === null ? head : `${fork}..${head}`;
  const args = ["log", "-m", "--full-history", "--reverse", "--diff-filter=D", "--no-renames", "--name-only", "-z"];
  const log = await runGit(context.root, [...args, `--format=${COMMIT_MARK}%H %P`, range, "--", RECORD_GLOB]);
  return log.stdout
    .split(COMMIT_MARK)
    .filter((chunk) => chunk.length > 0)
    .flatMap((chunk) => {
      const [header = "", ...paths] = chunk.split(NUL).map((part) => part.replace(LINE_BREAK, ""));
      const [commit, ...parents] = header.split(SPACE).filter((part) => part.length > 0);
      const ids = idsOf(
        paths.filter((path) => path.length > 0),
        RECORD_GLOB,
      );
      return commit === undefined || ids.length === 0 ? [] : [{ commit, ids, parents }];
    });
}

function finishedIncarnations(
  context: VerifyContext,
  versions: readonly RecordVersion[],
  forkRecord: TaskRecord | null,
  id: string,
): Map<string, RecordVersion> {
  const { window } = context;
  const finished = new Map<string, RecordVersion>();
  const firstDone = (record: TaskRecord): RecordVersion | undefined =>
    versions.find((version) => version.record.status === DONE && keyOf(id, version.record) === keyOf(id, record));
  if (window.fork !== null && forkRecord?.status === DONE) {
    finished.set(keyOf(id, forkRecord), firstDone(forkRecord) ?? { commit: window.fork, record: forkRecord });
  }
  for (const version of versions) {
    const key = keyOf(id, version.record);
    if (finished.has(key) || version.record.status !== DONE || !inRange(window, version.commit)) continue;
    finished.set(key, firstDone(version.record) ?? version);
  }
  return finished;
}

async function forkRecordOf(context: VerifyContext, id: string): Promise<TaskRecord | null> {
  const { fork } = context.window;
  return fork === null ? null : recordAt(context.root, fork, id);
}

function isStillDone(current: TaskRecord | null, finished: TaskRecord): boolean {
  return current !== null && current.status === DONE && incarnationOf(current) === incarnationOf(finished);
}

function statusWord(current: TaskRecord | null, finished: TaskRecord): string {
  if (current === null) return DELETED_STATUS;
  return incarnationOf(current) === incarnationOf(finished) ? current.status : REPLACED_STATUS;
}

function keyOf(id: string, record: TaskRecord): string {
  return JSON.stringify([id, incarnationOf(record)]);
}
