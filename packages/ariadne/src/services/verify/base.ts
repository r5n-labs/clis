import { hasCommit, isAncestor, parentOf } from "../task-history";
import { type RecordVersion, shortCommit } from "./record-history";

export type ProvenBase = {
  commit: string | null;
  missing: string | null;
  standIn: string | null;
  older: string | null;
};

export type BaseInput = {
  root: string;
  head: string;
  recorded: string | null;
  amended: boolean;
  started: RecordVersion | null;
  written: boolean;
  fork: string | null;
};

const NO_BASE: ProvenBase = { commit: null, missing: null, older: null, standIn: null };

export async function provenBase(input: BaseInput): Promise<ProvenBase> {
  const { amended, head, recorded, root, started } = input;
  if (recorded === null) return NO_BASE;
  const tip = amended || started === null ? head : started.commit;
  const parent = started === null ? null : await parentOf(root, started.commit);
  const missing = await baseProblem(input, recorded, tip);
  if (missing === null) {
    const older =
      input.written && parent !== null && parent !== recorded && (await isAncestor(root, recorded, parent))
        ? `the base commit ${shortCommit(recorded)} is older than ${shortCommit(parent)}, the parent of the start commit`
        : null;
    return { commit: recorded, missing: null, older, standIn: null };
  }
  if (parent === null) return { commit: null, missing, older: null, standIn: null };
  const fork = input.written ? input.fork : null;
  if (fork !== null && !(await isAncestor(root, fork, parent))) {
    return { commit: fork, missing, older: null, standIn: `${shortCommit(fork)}, the fork of this range` };
  }
  return { commit: parent, missing, older: null, standIn: `${shortCommit(parent)}, the parent of the start commit` };
}

async function baseProblem(input: BaseInput, recorded: string, tip: string): Promise<string | null> {
  const { fork, root, written } = input;
  const short = shortCommit(recorded);
  if (!(await hasCommit(root, recorded))) return `the base commit ${short} is not in this clone`;
  if (!(await isAncestor(root, recorded, tip)))
    return `the base commit ${short} is not an ancestor of ${shortCommit(tip)}`;
  if (!written || fork === null || (await isAncestor(root, fork, recorded))) return null;
  return `the base commit ${short} does not descend from ${shortCommit(fork)}, the fork of this range`;
}
