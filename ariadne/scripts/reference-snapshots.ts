import fs from "node:fs";
import { join } from "node:path";
import type { Act } from "./reference-guard";
import { loadSource, type Query } from "./reference-kit";
import { stepsQuery } from "./reference-memory";
import { sleepActs } from "./reference-sleep";

const STATE = ".git/ari";
const PLACES = [".ari/designs", ".ari/tasks", "docs", `${STATE}/journal`, `${STATE}/locks`, `${STATE}/snapshots`];
const LINK_TARGET = "../../docs/outside.md";

export async function snapshotActs(root: string): Promise<Record<string, Act>> {
  const { listSnapshots, showSnapshot } = await loadSource("services/snapshots/query.ts");
  const { restoreSnapshot } = await loadSource("services/snapshots/restore.ts");
  const { saveSnapshot, snapshotAutomatically } = await loadSource("services/snapshots/save.ts");
  const { parseSnapshotEntry } = await loadSource("services/snapshots/schema.ts");
  const { systemClock } = await loadSource("services/clock.ts");
  const edited = (path: string, text: string | null) => () => {
    fs.rmSync(join(root, path), { force: true });
    if (text === null) fs.symlinkSync(LINK_TARGET, join(root, path));
    else fs.writeFileSync(join(root, path), text);
    return systemClock();
  };
  return {
    ...(await sleepActs(root)),
    listSnapshots: (task: string | null) => listSnapshots(root, { task: task ?? undefined }),
    parseSnapshotEntry: (value, file, hint) => parseSnapshotEntry(value, file, hint),
    restoreBeside: (id, path, text) => restoreSnapshot(root, id, { clock: edited(path, text) }),
    restoreSnapshot: (id, dryRun) => restoreSnapshot(root, id, { dryRun }),
    saveSnapshot: (options) => saveSnapshot(root, options),
    showSnapshot: (id) => showSnapshot(root, id),
    snapshotAutomatically: (task, trigger) => snapshotAutomatically(root, task, trigger),
  };
}

export const snapshotQueries: Record<string, Query> = {
  snapshots: stepsQuery({ acts: snapshotActs, places: PLACES, sorted: true }),
};
