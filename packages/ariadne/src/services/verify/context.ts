import type { AriConfig, CheckEvidence, GateKind, Pack, TaskStatus } from "../../domain/types";
import type { CheckRun, Notify } from "../evidence";
import type { Gates } from "../finished-gates";
import type { CheckoutGuard } from "./checkout";
import type { SigningSource } from "./signatures";

export type AttestedGate = { gate: GateKind | "decision"; stage: string; reason: string };

export type Findings = { problems: string[]; attested: AttestedGate[] };

export type VerifyModeKind = "base" | "all" | "local";

export type SharedRun = { evidence: CheckEvidence; changed: string | null };

export type VerifyWindow = {
  mode: VerifyModeKind;
  head: string;
  fork: string | null;
  ranged: boolean;
  target: string | null;
  commits: ReadonlySet<string> | null;
  policy: readonly string[];
};

export type RangedWindow = VerifyWindow & { fork: string; target: string };

export type VerifyContext = {
  root: string;
  config: AriConfig;
  packs: readonly Pack[];
  window: VerifyWindow;
  results: Map<string, Promise<SharedRun>>;
  trees: Map<string, Promise<Record<string, string>>>;
  gates: Map<string, Promise<Gates | null>>;
  checkout: CheckoutGuard;
  signing: SigningSource;
  notify: Notify | undefined;
};

export type GateOutcome = { current: boolean; details: string[]; attested?: string; failing?: CheckRun[] };

export const DONE = "done";
export const UNFINISHED: ReadonlySet<TaskStatus> = new Set(["active", "blocked"]);

export function inRange(window: VerifyWindow, commit: string): boolean {
  return window.commits === null || window.commits.has(commit);
}

export function hasRange(window: VerifyWindow): window is RangedWindow {
  return window.mode !== "all" && window.ranged && window.fork !== null && window.target !== null;
}
