import { join, resolve } from "node:path";
import { Exit, errorMessage } from "@r5n/cli-core";
import { object, string } from "banditypes";
import { blockCommand } from "../../domain/commands";
import { isWaiting } from "../../domain/outcomes";
import { resolvePack } from "../../domain/packs";
import type { JournalEvent } from "../../domain/types";
import { treeHash } from "../repo";
import { insideRun } from "../run-marker";
import { sleepWhenPending } from "../sleep";
import { snapshotAutomatically } from "../snapshots/save";
import { appendJournal, listProjectPacks, RECORD_GLOB } from "../store";
import type { ActiveWorkspace } from "./active";
import { canonicalPath, faultOf, inside, type Project, type ProjectFinder, projectFinder } from "./projects";
import { ariInstalledAt, faultText, hooksWithoutState, missingStateText, sessionStartText } from "./session-start";
import { readState, writeAtomically } from "./settings-file";
import { shellDecision } from "./shell-policy";
import {
  type HookAdapter,
  type HookDecision,
  type HookEvent,
  type HookInput,
  type HookOutcome,
  PERMISSION_EVENTS,
} from "./types";
import { editProblem } from "./write-policy";

type StopMarker = { task: string; tree: string };
type OpenedProject = { project: Project | null; fault: string | null };
type HookSleepFailure = { when: string; hint: string };

const STOP_MARKER_FILE = "stop.json";
const JOURNAL_COMMAND_LIMIT = 500;
const DECISION_LIMIT_MILLISECONDS = 20_000;
const ALLOW: HookDecision = { kind: "allow" };
const SESSION_PARTS_LEFT_OUT = "ari left the context and the next action out of the session start";
const LATE_WARNING = "ari hook ran out of time";
const LATE_REASON = "ari could not check this in time";
const NO_PATH_REASON =
  "ari found no file path in the hook payload; retry the edit with your editor tool and a literal file path";
const NO_COMMAND_REASON = "ari found no command in the hook payload; retry the command";
const SLEEP_AT_STOP: HookSleepFailure = {
  hint: "Run 'ari memory --sleep' to see the failure, or set knowledge.sleepOnStop to false",
  when: "at stop",
};
const SLEEP_BEFORE_COMPACTION: HookSleepFailure = {
  hint: "Run 'ari memory --sleep' to see the failure",
  when: "before compaction",
};
const stopMarkerSchema = object({ task: string(), tree: string() });

export async function evaluateHook(input: HookInput, adapter: HookAdapter): Promise<HookOutcome> {
  const projects = projectFinder();
  if (PERMISSION_EVENTS.has(input.event)) return inTime(input, permissionDecision(projects, input));
  if (input.event === "session-start") return sessionStart(projects, input, adapter);
  const project = await projects.at(input.cwd);
  if (project === null) return decided(ALLOW);
  if (project.workspace === null) return skipped(input, project.fault ?? "");
  try {
    const warnings: string[] = [];
    const decision = await decide(input, project.workspace, warnings);
    return { ...decided(decision), warning: warnings.length === 0 ? null : warnings.join("; ") };
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    return skipped(input, faultOf(error));
  }
}

function skipped({ event }: HookInput, fault: string): HookOutcome {
  return { ...decided(ALLOW), warning: `ari hook skipped ${event}: ${fault}` };
}

async function sessionStart(projects: ProjectFinder, input: HookInput, adapter: HookAdapter): Promise<HookOutcome> {
  const opened = await openedProject(projects, input.cwd);
  if (opened.fault !== null) return ariInstalledAt(input.cwd, adapter) ? stateFault(opened.fault) : decided(ALLOW);
  const { project } = opened;
  if (project === null) {
    return decided(hooksWithoutState(input.cwd, adapter) ? context(missingStateText()) : ALLOW);
  }
  if (project.workspace === null) return stateFault(project.fault ?? "");
  const warnings: string[] = [];
  const text = await sessionStartText(project.workspace, warnings);
  return { ...decided(context(text)), warning: warnings.length === 0 ? null : warnings.join("; ") };
}

async function openedProject(projects: ProjectFinder, cwd: string): Promise<OpenedProject> {
  try {
    return { fault: null, project: await projects.at(cwd) };
  } catch (error) {
    return { fault: error instanceof Exit ? faultOf(error) : errorMessage(error), project: null };
  }
}

function stateFault(fault: string): HookOutcome {
  return { ...decided(context(faultText(fault))), warning: `${SESSION_PARTS_LEFT_OUT} (${fault})` };
}

function context(text: string): HookDecision {
  return { kind: "context", text };
}

async function inTime({ event }: HookInput, decision: Promise<HookDecision>): Promise<HookOutcome> {
  const limit = Promise.withResolvers<HookOutcome>();
  const timer = setTimeout(limit.resolve, DECISION_LIMIT_MILLISECONDS, undecided(event));
  try {
    return await Promise.race([limit.promise, decision.then(decided)]);
  } finally {
    clearTimeout(timer);
  }
}

function undecided(event: HookEvent): HookOutcome {
  const reason = `${LATE_REASON}; retry the ${event === "before-edit" ? "edit" : "command"}`;
  return { decision: { kind: "deny", reason }, expired: true, warning: LATE_WARNING };
}

function decided(decision: HookDecision): HookOutcome {
  return { decision, expired: false, warning: null };
}

async function permissionDecision(projects: ProjectFinder, input: HookInput): Promise<HookDecision> {
  const { command, cwd, event, paths } = input;
  const home = await projects.at(cwd);
  if (event === "before-shell" && command !== null) return shellDecision(projects, command, cwd);
  if (event === "before-edit" && paths.length > 0) return editDecision(projects, input);
  if (home === null) return ALLOW;
  return { kind: "deny", reason: event === "before-edit" ? NO_PATH_REASON : NO_COMMAND_REASON };
}

async function editDecision(projects: ProjectFinder, input: HookInput): Promise<HookDecision> {
  const problems: string[] = [];
  for (const path of input.paths) {
    const problem = await editProblem(projects, resolve(input.cwd, path));
    if (problem !== null) problems.push(problem);
  }
  return problems.length === 0 ? ALLOW : { kind: "deny", reason: problems.join("; ") };
}

async function decide(input: HookInput, workspace: ActiveWorkspace, warnings: string[]): Promise<HookDecision> {
  switch (input.event) {
    case "before-edit":
    case "before-shell":
      return ALLOW;
    case "after-tool":
      journal(workspace, toolEvent(input, workspace));
      return ALLOW;
    case "stop": {
      const decision = await stopDecision(workspace, warnings);
      if (decision.kind === "allow" && workspace.config.knowledge.sleepOnStop) {
        await sleepFromHook(workspace.root, warnings, SLEEP_AT_STOP);
      }
      return decision;
    }
    case "pre-compact": {
      const snapshot = await snapshotBeforeCompaction(workspace);
      if (snapshot !== null) warnings.push(snapshot);
      journal(workspace, { detail: {}, type: "compact" });
      await sleepFromHook(workspace.root, warnings, SLEEP_BEFORE_COMPACTION);
      return ALLOW;
    }
    case "session-start":
      return ALLOW;
  }
}

function toolEvent(input: HookInput, workspace: ActiveWorkspace): Omit<JournalEvent, "at" | "task"> {
  const root = canonicalPath(workspace.root);
  const paths = input.paths.flatMap((path) => inside(root, canonicalPath(resolve(input.cwd, path))) ?? []);
  if (paths.length > 0) return { detail: { paths }, type: "edit" };
  if (input.command !== null) {
    return { detail: { command: input.command.slice(0, JOURNAL_COMMAND_LIMIT) }, type: "shell" };
  }
  return { detail: input.tool === null ? {} : { tool: input.tool }, type: "tool" };
}

async function stopDecision(workspace: ActiveWorkspace, warnings: string[]): Promise<HookDecision> {
  const { task } = workspace;
  if (task === null || task.record.status !== "active" || insideRun()) return ALLOW;
  const id = task.contract.id;
  const tree = await treeHash(workspace.root, [RECORD_GLOB]);
  if (task.record.evidence.at(-1)?.treeHash === tree) return ALLOW;
  if (task.record.lastFailure?.treeHash === tree && waits(workspace)) return ALLOW;
  const path = join(workspace.state, STOP_MARKER_FILE);
  const marker = readState<StopMarker | null>(path, stopMarkerSchema, null);
  if (marker?.task === id && marker.tree === tree) return ALLOW;
  try {
    journal(workspace, { detail: { blocked: true }, type: "stop" });
  } catch (error) {
    warnings.push(`ari hook stop could not append to the journal: ${errorMessage(error)}`);
  }
  writeAtomically(path, `${JSON.stringify({ task: id, tree })}\n`);
  return {
    kind: "block",
    reason: `Task "${id}" has changes that no gate has passed yet. Run 'ari check', fix what it reports, then 'ari done'. If you are stuck, run '${blockCommand(id)}' for a person.`,
  };
}

function waits({ root, task }: ActiveWorkspace): boolean {
  if (task === null) return false;
  const stage = resolvePack(task.contract.pack, listProjectPacks(root)).stages[task.record.stage];
  return stage !== undefined && isWaiting(task.record, stage.name);
}

async function snapshotBeforeCompaction(workspace: ActiveWorkspace): Promise<string | null> {
  if (workspace.task === null) return null;
  const snapshot = await snapshotAutomatically(workspace.root, workspace.task.contract.id, "pre-compact");
  return snapshot.warning;
}

async function sleepFromHook(root: string, warnings: string[], failure: HookSleepFailure): Promise<void> {
  if (insideRun()) return;
  try {
    warnings.push(...((await sleepWhenPending(root))?.warnings ?? []));
  } catch (error) {
    throw new Exit(`the sleep pass ${failure.when} failed (${errorMessage(error)})`, failure.hint);
  }
}

function journal(workspace: ActiveWorkspace, event: Omit<JournalEvent, "at" | "task">): void {
  if (workspace.task === null) return;
  appendJournal(workspace.state, { ...event, at: new Date().toISOString(), task: workspace.task.contract.id });
}
