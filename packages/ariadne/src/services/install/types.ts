import type { AgentRef } from "../../domain/types";
import type { RoutingChoice } from "../agents/routing-setup";
import type { SetupResult } from "../decisions/git-signing";
import type { InstallScope } from "../integrations/scope";
import type { ClaudeStateServer } from "../legacy/claude-state";
import type { LegacyFindings } from "../legacy/detect";

export type InstallAgent = "claude" | "codex" | "gemini" | "cursor" | "copilot";
export type AgentKind = "hooks";
export type TargetKind = AgentKind | "config" | "git" | "routing" | "memory" | "signing";
export type TargetStatus = "current" | "outdated" | "missing";
export type TargetAction = "created" | "updated" | "unchanged" | "skipped" | "failed" | "pending";
export type Problem = { message: string; hint: string };

export type AgentInfo = {
  agent: InstallAgent;
  label: string;
  support: "verified" | "partial";
  binaries: readonly string[];
  binary: string | null;
  path: string | null;
  version: string | null;
  kinds: readonly AgentKind[];
  preset: boolean;
};

export type TargetState = {
  id: string;
  agent: InstallAgent | null;
  kind: AgentKind | "config" | "git";
  scope: InstallScope;
  file: string;
  status: TargetStatus;
  problem: Problem | null;
  settingsPending?: boolean;
  untracked?: boolean;
};

export type ConfiguredAgent = { name: string; roles: readonly string[]; model: string | null };

export type InstallState = {
  root: string;
  legacy: LegacyState;
  instructions: readonly HiddenInstructions[];
  initialised: boolean;
  configInvalid: boolean;
  pack: string | null;
  packs: readonly { name: string; description: string }[];
  agents: readonly AgentInfo[];
  targets: readonly TargetState[];
  gitHooksDirectory: string;
  hookManager: { name: string; hint: string; lines: readonly string[]; runsAri: boolean } | null;
  configured: readonly ConfiguredAgent[];
  routing: { task: AgentRef | null; review: AgentRef | null; reviewCommand: string | null };
  signingRequired?: boolean;
  runSetup?: readonly (readonly string[])[];
};

export type InstallAnswers = {
  init: boolean;
  pack: string | null;
  agents: readonly InstallAgent[];
  targets: readonly string[];
  recommended: boolean;
  routing: RoutingChoice | null;
  signing?: SetupResult;
  runSetup?: readonly string[];
};

export type PlannedTarget = {
  id: string;
  agent: InstallAgent | null;
  kind: TargetKind;
  scope: InstallScope;
  file: string | null;
  skip: string | null;
};

export type WarningCode =
  | "agent-not-found"
  | "agents-md-skipped"
  | "git-hooks-managed"
  | "hooks-twice"
  | "hooks-untracked"
  | "legacy-integrations"
  | "run-setup-untrusted"
  | "target-blocked";

export type InstallWarning = { code: WarningCode; message: string; fix: string; drop: readonly string[] };

export type InstallPlan = {
  init: boolean;
  pack: string | null;
  targets: readonly PlannedTarget[];
  routing: RoutingChoice | null;
  warnings: readonly InstallWarning[];
  signing?: SetupResult;
  runSetup?: readonly string[];
};

export type TargetReport = {
  agent: string | null;
  kind: TargetKind;
  scope: InstallScope;
  file: string | null;
  key: string | null;
  action: TargetAction;
  detail: string | null;
  reason: string | null;
  hint: string | null;
  undo: string | null;
};

export type LegacyState = { project: LegacyFindings; user: LegacyFindings; claude: readonly ClaudeStateServer[] };

export type HiddenInstructions = { file: string; line: string };

export type InstallCheck = { name: string; ok: boolean; detail: string; hint: string | null };
