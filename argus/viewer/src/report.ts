export type ReviewContext = {
  language: string;
  path: string;
  source: string;
  related: { path: string; source: string }[];
  unresolved?: { path: string; expressions: string[] }[];
  referenceScope?: string;
  notes?: string[];
};

export type Verdict = "confirmed" | "false_positive" | "deferred" | "uncertain";

type ReviewQueue = "findings" | "context" | "documentation";

type Question = {
  id: string;
  type: "choice";
  instructions: string;
  criteria: Record<string, string>;
  context: "target" | "class" | "references" | "file";
  contextFiles: string[];
  include: string[];
  hasComments: boolean;
  flag: string[];
  minConfidence: number;
  minConcernProbability?: number;
  reviewQueues?: Record<string, ReviewQueue>;
};

type Evaluation = {
  version: number;
  inputHash: string;
  questionHash: string;
  targetId: string;
  questionId: string;
  answer: { type: "choice"; choice: string; confidence: number; probabilities: Record<string, number> };
  model: string;
  evaluatedAt: string;
  requestId: string;
};

type Verification = {
  reviewId: string;
  verdict: Verdict;
  rationale: string;
  evidence: { path: string; sha256: string }[];
  reviewer: { model: string; promptVersion: string };
  verifiedAt: string;
};

type Result = {
  reviewId: string;
  definitionId: string;
  instructions: string;
  verification: Verification | null;
  path: string;
  line: number;
  target: string;
  group: string;
  question: string;
  inputHash: string;
  questionHash: string;
  contextId: string;
  status: string;
  reason: string | null;
  contextReview: {
    expanded: boolean;
    note: string | null;
    unresolved: { path: string; expressions: string[] }[];
    notes: string[];
  };
  flagged: boolean;
  concernProbability: number;
  selectionReason: string | null;
  evaluation: Evaluation | null;
  initialEvaluation: Evaluation | null;
};

export type Report = {
  formatVersion: number;
  snapshotId: string | null;
  verdictFile?: string;
  verificationSummary: {
    confirmed: number;
    deferred: number;
    falsePositives: number;
    uncertain: number;
    total: number;
    acceptanceRate: number | null;
  };
  root: string;
  model: string;
  generatedAt: string;
  summary: {
    files: number;
    targets: number;
    questions: number;
    checked: number;
    pending: number;
    blocked: number;
    flagged: number;
    requests: number;
  };
  skipped: { path: string; reason: string }[];
  results: Result[];
  contexts: Record<string, ReviewContext>;
  questions: Record<string, Question>;
};
