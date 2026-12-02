import type { KnowledgeKind } from "../domain/types";

export const LEDGER_VERSION = 1;
export const LEDGER_KINDS = ["pass", "apply", "undo"] as const;

export type ArchiveReason = "duplicate" | "decay" | "budget";
export type RetireReason = ArchiveReason | "merge" | "proposal";
export type PrunedJournal = { task: string; events: number };
export type PromotedNotes = { task: string; notes: number[] };
export type FileSnapshot = { sha256: string; encoding: "utf8" | "base64"; content: string };
export type LedgerArchived = {
  id: string;
  reason: RetireReason;
  supersededBy: string | null;
  original: FileSnapshot;
  sha256: string;
};
export type LedgerCreated = {
  id: string;
  kind: KnowledgeKind;
  origin: "merge" | "promotion";
  replaces: string[];
  task: string | null;
  notes: number[];
  sha256: string;
};
export type LedgerFile = { id: string; sha256: string };
export type LedgerWork = {
  kind: "pass" | "apply";
  forced: boolean;
  reason: string | null;
  proposal: { sha256: string } | null;
  pruned: PrunedJournal[];
  archived: LedgerArchived[];
  created: LedgerCreated[];
  promoted: PromotedNotes[];
};
export type LedgerUndo = {
  kind: "undo";
  undoes: string;
  restored: LedgerFile[];
  removed: LedgerFile[];
  unpromoted: PromotedNotes[];
};
export type LedgerBody = LedgerWork | LedgerUndo;
export type LedgerEntry = LedgerBody & { version: typeof LEDGER_VERSION; id: string; at: string };
export type LedgerWorkEntry = LedgerWork & { version: typeof LEDGER_VERSION; id: string; at: string };
