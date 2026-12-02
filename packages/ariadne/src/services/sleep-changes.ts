import { readFileSync } from "node:fs";
import type { KnowledgeEntry } from "../domain/types";
import { entryPath, rewriteEntry } from "./knowledge";
import { digestOf, snapshotOf } from "./sleep-ledger";
import type { LedgerArchived, LedgerCreated, RetireReason } from "./sleep-ledger-types";

export type Retirement = { after: KnowledgeEntry; reason: RetireReason };
export type Creation = {
  entry: KnowledgeEntry;
  origin: "merge" | "promotion";
  replaces: string[];
  task: string | null;
  notes: number[];
};

export function commitRetirements(root: string, retirements: readonly Retirement[]): LedgerArchived[] {
  return retirements.map(({ after, reason }) => {
    const path = entryPath(root, after.id);
    const original = snapshotOf(readFileSync(path));
    rewriteEntry(root, after);
    return { id: after.id, original, reason, sha256: digestOf(path), supersededBy: after.supersededBy };
  });
}

export function recordCreations(root: string, creations: readonly Creation[]): LedgerCreated[] {
  return creations.map(({ entry, notes, origin, replaces, task }) => ({
    id: entry.id,
    kind: entry.kind,
    notes,
    origin,
    replaces,
    sha256: digestOf(entryPath(root, entry.id)),
    task,
  }));
}
