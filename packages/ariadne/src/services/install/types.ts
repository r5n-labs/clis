import type { AgentRef } from "../../domain/types";
import type { RoutingChoice } from "../agents/routing-setup";
import type { InstallScope } from "../integrations/scope";

export type InstallAgent = "claude" | "codex" | "gemini" | "cursor" | "copilot";
export type AgentKind = "hooks" | "mcp" | "skill";
export type TargetKind = AgentKind | "config" | "git" | "routing";
export type TargetStatus = "current" | "outdated" | "missing";
export type TargetAction = "created" | "updated" | "unchanged" | "skipped" | "failed" | "pending";
export type Problem = { message: string; hint: string };

export type AgentInfo = {
  agent: InstallAgent;
  label: string;
  support: "verified" | "partial";
  binaries: readonly string[];
  path: string | null;
  version: string | null;
  kinds: readonly AgentKind[];
  userScope: readonly AgentKind[];
  preset: boolean;
};

export type TargetPart = { name: string; status: TargetStatus };

export type TargetState = {
  id: string;
  agent: InstallAgent | null;
  kind: AgentKind | "config" | "git";
  scope: InstallScope;
  file: string;
  status: TargetStatus;
  problem: Problem | null;
  parts?: readonly TargetPart[];
};

export type ConfiguredAgent = { name: string; roles: readonly string[]; model: string | null };

export type InstallState = {
  root: string;
  initialised: boolean;
  pack: string | null;
  packs: readonly { name: string; description: string }[];
  agents: readonly AgentInfo[];
  targets: readonly TargetState[];
  gitHooksDirectory: string;
  hookManager: { name: string; hint: string; lines: readonly string[] } | null;
  configured: readonly ConfiguredAgent[];
  routing: { task: AgentRef | null; review: AgentRef | null; reviewCommand: string | null };
};

export type InstallAnswers = {
  init: boolean;
  pack: string | null;
  agents: readonly InstallAgent[];
  scope: InstallScope;
  targets: readonly string[];
  recommended: boolean;
  routing: RoutingChoice | null;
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
  | "claude-user-mcp"
  | "git-hooks-managed"
  | "hooks-twice"
  | "skill-twice"
  | "target-blocked";

export type InstallWarning = { code: WarningCode; message: string; fix: string; drop: readonly string[] };

export type InstallPlan = {
  init: boolean;
  pack: string | null;
  scope: InstallScope;
  targets: readonly PlannedTarget[];
  routing: RoutingChoice | null;
  warnings: readonly InstallWarning[];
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

export type InstallCheck = { name: string; ok: boolean; detail: string; hint: string | null };
