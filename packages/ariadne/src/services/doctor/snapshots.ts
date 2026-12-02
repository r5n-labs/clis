import { accessSync, constants, existsSync } from "node:fs";
import { dirname } from "node:path";
import { integrityProblems } from "../snapshots/integrity";
import { entryPath, readSnapshots, snapshotDirectory } from "../snapshots/store";
import { stateDirectory } from "../store";
import { type DoctorCheck, pass, quote, warn } from "./result";

const NAME = "snapshots";

export async function checkSnapshots(root: string): Promise<DoctorCheck> {
  const state = await stateDirectory(root);
  const directory = snapshotDirectory(state);
  const history = readSnapshots(state);
  const unreadable = history.unreadable.map(({ id, problem }) => ({
    detail: `${id} cannot be read (${problem})`,
    fix: `rm ${quote(entryPath(state, id))}`,
  }));
  const altered = history.entries.flatMap((entry) => {
    const problems = integrityProblems(entry);
    if (problems.length === 0) return [];
    return [
      { detail: `${entry.id} is not intact (${problems.join("; ")})`, fix: `rm ${quote(entryPath(state, entry.id))}` },
    ];
  });
  const blocked = unwritable(directory);
  const findings = [
    ...unreadable,
    ...altered,
    ...(blocked === null
      ? []
      : [
          {
            detail: `${blocked} is not writable, so automatic snapshots can only warn`,
            fix: `chmod u+w ${quote(blocked)}`,
          },
        ]),
  ];
  if (findings.length === 0)
    return pass(NAME, summary(history.entries.length, new Set(history.entries.map((entry) => entry.task)).size));
  return warn(
    NAME,
    findings.map((finding) => finding.detail).join("; "),
    findings.map((finding) => finding.fix).join(" && "),
  );
}

function summary(entries: number, tasks: number): string {
  if (entries === 0) return "no snapshots yet; the directory can be written";
  return `${entries} ${entries === 1 ? "entry" : "entries"} for ${tasks} ${tasks === 1 ? "task" : "tasks"}, all intact; the directory can be written`;
}

function unwritable(directory: string): string | null {
  const target = nearestExisting(directory);
  try {
    accessSync(target, constants.W_OK);
    return null;
  } catch {
    return target;
  }
}

function nearestExisting(path: string): string {
  let current = path;
  while (!existsSync(current) && dirname(current) !== current) current = dirname(current);
  return current;
}
