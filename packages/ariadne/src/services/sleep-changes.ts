import { existsSync, readFileSync } from "node:fs";
import { sha256Hex } from "../domain/hash";
import { serialiseEntry } from "../domain/knowledge";
import { diffLines } from "../domain/line-diff";
import type { KnowledgeEntry } from "../domain/types";
import { rewriteEntry } from "./knowledge";
import { snapshotOf } from "./sleep-ledger";
import type { LedgerArchived, LedgerCreated, RetireReason } from "./sleep-ledger-types";
import { knowledgePath } from "./store";

export type Retirement = { after: KnowledgeEntry; reason: RetireReason };
export type Creation = {
  entry: KnowledgeEntry;
  origin: "merge" | "promotion";
  replaces: string[];
  task: string | null;
  notes: number[];
};
export type EntryChange = {
  id: string;
  change: "created" | "archived" | "replaced";
  reason: string;
  supersededBy: string | null;
  diff: string[];
};

export function plannedRetirements(root: string, retirements: readonly Retirement[]): LedgerArchived[] {
  return retirements.map(({ after, reason }) => ({
    id: after.id,
    original: snapshotOf(readFileSync(knowledgePath(root, after.id))),
    reason,
    sha256: sha256Hex(serialiseEntry(after)),
    supersededBy: after.supersededBy,
  }));
}

export function plannedCreations(creations: readonly Creation[]): LedgerCreated[] {
  return creations.map(({ entry, notes, origin, replaces, task }) => ({
    id: entry.id,
    kind: entry.kind,
    notes,
    origin,
    replaces,
    sha256: sha256Hex(serialiseEntry(entry)),
    task,
  }));
}

export function commitRetirements(root: string, retirements: readonly Retirement[]): void {
  for (const { after } of retirements) rewriteEntry(root, after);
}

export function entryChanges(
  root: string,
  retirements: readonly Retirement[],
  creations: readonly Creation[],
): EntryChange[] {
  const created = creations.map(({ entry, origin }) => ({
    change: "created" as const,
    diff: diffLines("", serialiseEntry(entry)),
    id: entry.id,
    reason: origin,
    supersededBy: null,
  }));
  const retired = retirements.map(({ after, reason }) => ({
    change: reason === "merge" ? ("replaced" as const) : ("archived" as const),
    diff: diffLines(currentText(root, after.id), serialiseEntry(after)),
    id: after.id,
    reason,
    supersededBy: after.supersededBy,
  }));
  return [...created, ...retired];
}

function currentText(root: string, id: string): string {
  const path = knowledgePath(root, id);
  return existsSync(path) ? readFileSync(path, "utf8") : "";
}
