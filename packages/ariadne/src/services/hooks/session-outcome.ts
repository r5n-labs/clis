import { Exit, errorMessage } from "@r5n/cli-core";
import { faultOf, type Project, projectFinder } from "./projects";
import { ariInstalledAt, faultText, hooksWithoutState, missingStateText, sessionStart } from "./session-start";
import type { HookAdapter, HookDecision, HookInput, HookOutcome } from "./types";

export type HookScope = "project" | "user";
export type HookNotice = { text: string; key: string };
export type SessionOutcome = HookOutcome & { notice?: HookNotice };

type OpenedProject = { project: Project | null; fault: string | null };

const ALLOW: HookDecision = { kind: "allow" };
const SESSION_PARTS_LEFT_OUT = "ari left the context and the next action out of the session start";

export async function sessionOutcome(
  input: HookInput,
  adapter: HookAdapter,
  scope: HookScope,
): Promise<SessionOutcome> {
  const opened = await openedProject(input.cwd);
  if (opened.fault !== null) {
    return ariInstalledAt(input.cwd, adapter) ? stateFault(opened.fault, scope) : decided(ALLOW);
  }
  const { project } = opened;
  if (project === null) {
    return decided(hooksWithoutState(input.cwd, adapter) ? context(missingStateText(scope)) : ALLOW);
  }
  if (project.workspace === null) return stateFault(project.fault ?? "", scope);
  const warnings: string[] = [];
  const { notice, text } = await sessionStart(project.workspace, adapter, warnings, scope);
  return {
    ...decided(context(text)),
    ...(notice === null ? {} : { notice }),
    warning: warnings.length === 0 ? null : warnings.join("; "),
  };
}

async function openedProject(cwd: string): Promise<OpenedProject> {
  try {
    return { fault: null, project: await projectFinder().at(cwd) };
  } catch (error) {
    return { fault: error instanceof Exit ? faultOf(error) : errorMessage(error), project: null };
  }
}

function stateFault(fault: string, scope: HookScope): SessionOutcome {
  return { ...decided(context(faultText(fault, scope))), warning: `${SESSION_PARTS_LEFT_OUT} (${fault})` };
}

function context(text: string): HookDecision {
  return { kind: "context", text };
}

function decided(decision: HookDecision): SessionOutcome {
  return { decision, expired: false, warning: null };
}
