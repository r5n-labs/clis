import { join } from "node:path";
import type { Act } from "./reference-guard";
import { loadSource, type Query } from "./reference-kit";
import { stepsQuery } from "./reference-memory";

type Snapshot = { sha256: string };
type Entry = { archived?: { original: Snapshot }[] };

const STATE = ".git/ari";
const WATCHED = [
  ".ari/knowledge",
  ".ari/tasks",
  `${STATE}/journal`,
  `${STATE}/local/knowledge`,
  `${STATE}/locks`,
  `${STATE}/sleep`,
];

export async function sleepActs(root: string): Promise<Record<string, Act>> {
  const { applyProposal, previewProposal } = await loadSource("services/sleep-apply.ts");
  const ledger = await loadSource("services/sleep-ledger.ts");
  const { parseLedgerEntry } = await loadSource("services/sleep-ledger-schema.ts");
  const { sleepDue } = await loadSource("services/sleep-due.ts");
  const pass = await loadSource("services/sleep.ts");
  const undo = await loadSource("services/sleep-undo.ts");
  const [state, local] = [join(root, STATE), join(root, STATE, "local")];
  const wanted = (id: string | null) => id ?? undefined;
  const shown = (entry: Entry) => {
    const archived = entry.archived?.map((one) => {
      const original = ledger.snapshotOf(ledger.snapshotBytes(one.original));
      return { ...one, original: { ...original, sha256: one.original.sha256 } };
    });
    return archived ? { ...entry, archived } : entry;
  };
  return {
    applyProposal: (file, force) => applyProposal(root, join(root, file), { force }),
    parseLedgerEntry: (value, file, hint) => shown(parseLedgerEntry(value, file, hint)),
    previewProposal: (file, force) => previewProposal(root, join(root, file), { force }),
    previewSleep: () => pass.previewSleep(root),
    previewUndo: (id) => undo.previewUndo(root, wanted(id)),
    readLedger: () => ledger.readLedger(state).map(shown),
    readSleepFacts: async (candidates) => sleepDue(await pass.readSleepFacts(root, { candidates })),
    restoreKnowledge: (id) => undo.restoreKnowledge(root, local, id),
    sleep: () => pass.sleep(root),
    sleepDue: (facts) => sleepDue(facts),
    sleepWhenPending: () => pass.sleepWhenPending(root),
    undoneBy: () => [...ledger.undoneBy(ledger.readLedger(state))],
    undoSleep: (id) => undo.undoSleep(root, wanted(id)),
  };
}

export const sleepQueries: Record<string, Query> = {
  sleep: stepsQuery({ acts: sleepActs, places: WATCHED, sorted: true }),
};
