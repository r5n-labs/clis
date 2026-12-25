import type { InstallAgent } from "../install/types";
import type { UserSkill } from "../install/user-skill";
import type { InstallScope } from "../integrations/scope";

export type UninstallKind = "hooks" | "mcp" | "skill" | "user-skill" | "git";
export type UninstallRowKind = UninstallKind | "memory" | "manifest";
export type UninstallAction = "removed" | "restored" | "unchanged" | "skipped" | "failed";

export type UninstallSelection = {
  agents: readonly InstallAgent[] | undefined;
  kinds: ReadonlySet<UninstallKind> | undefined;
  scope: InstallScope;
};

export type UninstallTarget = {
  agent: InstallAgent | null;
  kind: UninstallKind;
  scope: InstallScope;
  skip: string | null;
  skill?: UserSkill;
};

export type UninstallPlan = { scope: InstallScope; targets: readonly UninstallTarget[]; clearsState: boolean };

export type UninstallRow = {
  agent: string | null;
  kind: UninstallRowKind;
  scope: InstallScope;
  file: string | null;
  action: UninstallAction;
  detail: string | null;
  reason: string | null;
  hint: string | null;
};

export type Kept = { what: string; how: string };
