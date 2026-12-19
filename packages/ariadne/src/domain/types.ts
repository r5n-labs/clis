import type { Priority } from "./priority";
import type { ReviewArgus } from "./review-argus";
import type { UsageParserName } from "./usage-parsers";

export type CheckExpectation = "pass" | "fail" | "regression";

export type CheckSpec = { name: string; run: string; expect: CheckExpectation; timeoutSeconds: number };

export type Criterion = { id: string; text: string; checks: string[] };

export type Contract = {
  id: string;
  title: string;
  pack: string;
  scope: string[];
  lock: string[];
  depends: string[];
  criteria: Criterion[];
  checks: CheckSpec[];
  invariants: string[];
  budget: { attempts: number };
  priority?: Priority;
  labels?: string[];
  body: string;
};

export const TASK_STATUSES = ["draft", "ready", "active", "blocked", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export type CheckSelection = "all" | "criteria" | `expect:${CheckExpectation}`;

export type Gate =
  | { kind: "criteria" }
  | { kind: "checks"; select: CheckSelection; expect: "pass" | "fail" }
  | { kind: "invariants" }
  | { kind: "scope" }
  | { kind: "locked" }
  | { kind: "tests-unchanged" }
  | { kind: "regression" }
  | { kind: "artifact"; path: string; minBytes: number; sections?: string[]; traceable?: boolean }
  | { kind: "approval" }
  | { kind: "review" }
  | { kind: "command"; run: string };

export type GateKind = Gate["kind"];

export type Stage = { name: string; instruction: string; gates: Gate[] };

export type Pack = { name: string; description: string; stages: Stage[] };

export type CommandOutcome = {
  command: string;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  outputSha256: string;
  outputTail: string;
};

export type CheckEvidence = CommandOutcome & { name: string; expect: "pass" | "fail"; ok: boolean };

export type GateResult = { gate: GateKind; ok: boolean; summary: string; details: string[]; checks: CheckEvidence[] };

export type StageEvidence = {
  stage: string;
  at: string;
  treeHash: string;
  gates: GateResult[];
  testHashes: Record<string, string>;
};

export type FailedAttempt = { stage: string; at: string; treeHash: string; gates: GateResult[] };

export const HISTORY_TYPES = [
  "created",
  "ready",
  "started",
  "advanced",
  "done",
  "failed",
  "amended",
  "blocked",
  "resolved",
  "approved",
] as const;
export type HistoryType = (typeof HISTORY_TYPES)[number];

export type HistoryEvent = {
  at: string;
  type: HistoryType;
  stage: string | null;
  detail: string | null;
  by: string | null;
};

export type ReviewedState = { treeHash: string | null; artifactHashes: Record<string, string> };

export type Approval = ReviewedState & { stage: string; at: string; by: string };

export type ApprovedStage = Omit<Approval, "at">;

export const DECISION_KINDS = ["stage", "answer", "contract"] as const;
export type DecisionKind = (typeof DECISION_KINDS)[number];

export type SignatureEntry = { kind: DecisionKind; at: string; signer: string; payload: string; signature: string };

export const SIGNING_POLICIES = ["off", "required"] as const;
export type SigningPolicy = (typeof SIGNING_POLICIES)[number];

export const NOTE_AUTHORS = ["run"] as const;
export type NoteAuthor = (typeof NOTE_AUTHORS)[number];

export type Note = { at: string; text: string; promoted: boolean; by?: NoteAuthor };

export type TaskRecord = {
  id: string;
  status: TaskStatus;
  stage: number;
  base: string | null;
  contractHash: string | null;
  gatesHash: string | null;
  lockHashes: Record<string, string>;
  stageTestHashes: Record<string, string>;
  attempts: number;
  approvals: Approval[];
  evidence: StageEvidence[];
  lastFailure: FailedAttempt | null;
  notes: Note[];
  knowledgeUsed: string[];
  journalStats: Record<string, number> | null;
  question: string | null;
  history: HistoryEvent[];
  signatures?: SignatureEntry[];
};

export type Task = { contract: Contract; record: TaskRecord };

export type KnowledgeKind = "fact" | "decision" | "constraint" | "pattern" | "gotcha";

export type KnowledgeStatus = "active" | "archived";

export type KnowledgeEntry = {
  id: string;
  kind: KnowledgeKind;
  scope: string[];
  sources: string[];
  status: KnowledgeStatus;
  supersedes: string[];
  supersededBy: string | null;
  created: string;
  text: string;
};

export type AgentRole = "task" | "review";

export type AgentRef = { agent: string; model: string | null };

export type AgentConfig = {
  command: string[];
  reviewCommand?: string[];
  model?: string;
  modelFlag?: string;
  env?: string[];
  inheritEnv?: boolean;
  timeoutSeconds?: number;
  roles?: AgentRole[];
};

export type RunNotify = { command: string[]; env: string[]; timeoutSeconds: number };

export type RunSettings = {
  turnTimeoutSeconds: number;
  retries: number;
  retryDelaySeconds: number;
  branch: string;
  worktrees: string;
  copy: string[];
  setup: string[][];
  usage: Record<string, UsageParserName>;
  workers: number;
  watchIntervalSeconds: number;
  notify?: RunNotify;
};

export type AriConfig = {
  pack: string;
  requireTask: boolean;
  checkTimeoutSeconds: number;
  testGlobs: string[];
  regression: { setup: string[] };
  review: { command: string | null; agent?: string; model?: string; argus?: ReviewArgus; timeoutSeconds?: number };
  context: { budget: number; journalTail: number; briefBytes: number };
  hooks: { brief: boolean };
  knowledge: {
    maxEntryBytes: number;
    maxBytes: number;
    decayAfterTasks: number;
    duplicateSimilarity: number;
    mergeSimilarity: number;
    rehearsalTasks: number;
    sleepOnStop: boolean;
  };
  snapshots: { auto: boolean; keep: number };
  run: RunSettings;
  agents: Record<string, AgentConfig>;
  routing: { default: AgentRef | null; stages: Record<string, AgentRef>; review: AgentRef | null };
  decisions?: { signing: SigningPolicy };
};

export const JOURNAL_EVENT_TYPES = [
  "edit",
  "shell",
  "tool",
  "check",
  "done",
  "context",
  "note",
  "stop",
  "compact",
  "session",
] as const;
export type JournalEventType = (typeof JOURNAL_EVENT_TYPES)[number];

export type JournalEvent = {
  at: string;
  type: JournalEventType;
  task: string;
  detail: Record<string, string | number | boolean | string[]>;
};

export type ActivePointer = { task: string; since: string };

export type NextActionKind = "continue" | "wait" | "resolve" | "start" | "fix" | "ready" | "new";

export type NextAction = {
  action: NextActionKind;
  task: string | null;
  stage: string | null;
  instruction: string;
  commands: string[];
};
