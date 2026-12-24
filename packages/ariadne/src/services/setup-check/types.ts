import type { ActiveWorkspace } from "../hooks/active";
import type { SetupReader, Unreadable } from "./reader";

export type SetupScope = "user" | "project" | "update";
export type SetupFinding = { id: string; scope: SetupScope; problem: string; command: string };
export type SetupInput = {
  agent: string | null;
  workspace: ActiveWorkspace | null;
  env: NodeJS.ProcessEnv;
  userCopy?: boolean;
};
export type SetupProbe = { id: string; scope: SetupScope; run(input: SetupInput, read: SetupReader): SetupFinding[] };
export type SetupResult = { findings: SetupFinding[]; unreadable: Unreadable[] };
