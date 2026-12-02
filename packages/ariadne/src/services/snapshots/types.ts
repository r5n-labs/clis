import type { Note, TaskStatus } from "../../domain/types";
import type { FileSnapshot } from "../sleep-ledger-types";

export const SNAPSHOT_VERSION = 1;
export const SNAPSHOT_TRIGGERS = ["manual", "pre-compact", "approve", "stage"] as const;
export const SNAPSHOT_KINDS = ["save", "restore"] as const;

export type SnapshotTrigger = (typeof SNAPSHOT_TRIGGERS)[number];
export type AutomaticTrigger = Exclude<SnapshotTrigger, "manual">;
export type SnapshotKind = (typeof SNAPSHOT_KINDS)[number];

export type SnapshotContract = { sha256: string; text: string };
export type SnapshotRecord = { pack: string; stage: number; stageName: string | null; status: TaskStatus };
export type SnapshotArtifact = { path: string; file: FileSnapshot };
export type SnapshotContext = {
  budget: number;
  estimatedTokens: number;
  knowledge: string[];
  sha256: string;
  text: string;
};
export type SnapshotPlan = {
  contract: SnapshotContract;
  record: SnapshotRecord;
  artifacts: SnapshotArtifact[];
  notes: Note[];
  context: SnapshotContext;
};
export type RestoredFile = { path: string; before: FileSnapshot | null; sha256: string };

type Head = { version: typeof SNAPSHOT_VERSION; id: string; at: string };
type Body = { task: string; pruned: string[] };

export type SaveBody = Body & SnapshotPlan & { kind: "save"; trigger: SnapshotTrigger; reason: string | null };
export type RestoreBody = Body & { kind: "restore"; restores: string; written: RestoredFile[] };
export type SnapshotBody = SaveBody | RestoreBody;
export type SaveEntry = SaveBody & Head;
export type RestoreEntry = RestoreBody & Head;
export type SnapshotEntry = SaveEntry | RestoreEntry;
export type UnreadableSnapshot = { id: string; problem: string };
export type SnapshotHistory = { entries: SnapshotEntry[]; unreadable: UnreadableSnapshot[] };
