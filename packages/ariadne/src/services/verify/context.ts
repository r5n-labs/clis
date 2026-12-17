import type { AriConfig, CheckEvidence, Pack } from "../../domain/types";
import type { CheckoutGuard } from "./checkout";

export type VerifyModeKind = "base" | "all" | "local";

export type SharedRun = { evidence: CheckEvidence; changed: string | null };

export type VerifyWindow = {
  mode: VerifyModeKind;
  head: string;
  fork: string | null;
  ranged: boolean;
  target: string | null;
  commits: ReadonlySet<string> | null;
};

export type VerifyContext = {
  root: string;
  config: AriConfig;
  packs: readonly Pack[];
  window: VerifyWindow;
  results: Map<string, Promise<SharedRun>>;
  trees: Map<string, Promise<Record<string, string>>>;
  checkout: CheckoutGuard;
};

export type GateOutcome = { current: boolean; details: string[] };

export const DONE = "done";

export function inRange(window: VerifyWindow, commit: string): boolean {
  return window.commits === null || window.commits.has(commit);
}
