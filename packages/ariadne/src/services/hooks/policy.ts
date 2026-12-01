import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Exit } from "@r5n/cli-core";
import { object, string } from "banditypes";
import { matchesAny } from "../../domain/glob";
import type { JournalEvent, Task } from "../../domain/types";
import { repositoryRoot, treeHash } from "../repo";
import { ARI_DIRECTORY, appendJournal, isAriPath, RECORD_GLOB } from "../store";
import { type ActiveWorkspace, openActiveWorkspace } from "./active";
import { consolidateMemory, taskContext } from "./memory";
import { runsAriApprove, skipsCommitHooks } from "./shell-words";
import type { HookDecision, HookInput, HookOutcome } from "./types";

export type HookOptions = { clock?: () => string };

type StopMarker = { task: string; tree: string };

const AGENT_WRITABLE_ARI = [`${ARI_DIRECTORY}/tasks/*.md`, `${ARI_DIRECTORY}/designs/**`];
const STOP_MARKER_FILE = "stop.json";
const JOURNAL_COMMAND_LIMIT = 500;
const ALLOW: HookDecision = { kind: "allow" };
const stopMarkerSchema = object({ task: string(), tree: string() });

export async function evaluateHook(input: HookInput, options: HookOptions = {}): Promise<HookOutcome> {
  try {
    const root = await projectRoot(input.cwd);
    if (root === null) return { decision: ALLOW, warning: null };
    const workspace = await openActiveWorkspace(root);
    const at = (options.clock ?? (() => new Date().toISOString()))();
    return { decision: await decide(input, workspace, at), warning: null };
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    const hint = error.hint === undefined ? "" : ` (${error.hint})`;
    return { decision: ALLOW, warning: `ari hook allowed ${input.event} without a check: ${error.message}${hint}` };
  }
}

async function projectRoot(cwd: string): Promise<string | null> {
  if (!existsSync(cwd)) return null;
  try {
    const root = await repositoryRoot(cwd);
    return existsSync(join(root, ARI_DIRECTORY)) ? root : null;
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}

async function decide(input: HookInput, workspace: ActiveWorkspace, at: string): Promise<HookDecision> {
  switch (input.event) {
    case "before-edit":
      return editDecision(input, workspace);
    case "before-shell":
      return shellDecision(input.command ?? "");
    case "after-tool":
      journal(workspace, at, toolEvent(input, workspace));
      return ALLOW;
    case "stop":
      return stopDecision(workspace, at);
    case "pre-compact":
      journal(workspace, at, { detail: {}, type: "compact" });
      await consolidateMemory(workspace.root);
      return ALLOW;
    case "session-start":
      return sessionDecision(workspace, at);
  }
}

function editDecision(input: HookInput, workspace: ActiveWorkspace): HookDecision {
  const problems = input.paths.flatMap((path) => {
    const file = repositoryPath(workspace.root, input.cwd, path);
    if (file === null) return [];
    const problem = editProblem(file, workspace.task);
    return problem === null ? [] : [problem];
  });
  return problems.length === 0 ? ALLOW : { kind: "deny", reason: problems.join("; ") };
}

function editProblem(file: string, task: Task | null): string | null {
  if (isAriPath(file) && !matchesAny(file, AGENT_WRITABLE_ARI)) {
    return `${file} is written only by ari; use ari commands instead of editing it`;
  }
  if (task === null) return null;
  const id = task.contract.id;
  if (matchesAny(file, task.contract.lock)) return `${file} is locked by task "${id}" and must stay unchanged`;
  if (isAriPath(file) || matchesAny(file, task.contract.scope)) return null;
  return `${file} is outside the scope of task "${id}" (${task.contract.scope.join(", ")}); change the scope with a contract edit and 'ari amend ${id} --reason <text>', or ask a human`;
}

function repositoryPath(root: string, cwd: string, path: string): string | null {
  const file = relative(canonicalPath(root), canonicalPath(resolve(cwd, path)));
  if (file.length === 0 || file.startsWith("..") || isAbsolute(file)) return null;
  return file.split(sep).join("/");
}

function canonicalPath(path: string): string {
  if (existsSync(path)) return realpathSync(path);
  const parent = dirname(path);
  return parent === path ? path : join(canonicalPath(parent), basename(path));
}

function shellDecision(command: string): HookDecision {
  if (runsAriApprove(command)) {
    return { kind: "deny", reason: "'ari approve' records a human approval; ask a person to run it" };
  }
  if (skipsCommitHooks(command)) {
    return { kind: "deny", reason: "'git commit --no-verify' skips ari's pre-commit scope check; commit without it" };
  }
  return ALLOW;
}

function toolEvent(input: HookInput, workspace: ActiveWorkspace): Omit<JournalEvent, "at" | "task"> {
  const paths = input.paths.flatMap((path) => repositoryPath(workspace.root, input.cwd, path) ?? []);
  if (paths.length > 0) return { detail: { paths }, type: "edit" };
  if (input.command !== null) {
    return { detail: { command: input.command.slice(0, JOURNAL_COMMAND_LIMIT) }, type: "shell" };
  }
  return { detail: input.tool === null ? {} : { tool: input.tool }, type: "tool" };
}

async function stopDecision(workspace: ActiveWorkspace, at: string): Promise<HookDecision> {
  const { task } = workspace;
  if (task === null || task.record.status !== "active") return ALLOW;
  const id = task.contract.id;
  const tree = await treeHash(workspace.root, [RECORD_GLOB]);
  if (task.record.evidence.at(-1)?.treeHash === tree) return ALLOW;
  const marker = readStopMarker(workspace.state);
  if (marker?.task === id && marker.tree === tree) return ALLOW;
  writeStopMarker(workspace.state, { task: id, tree });
  journal(workspace, at, { detail: { blocked: true }, type: "stop" });
  return {
    kind: "block",
    reason: `Task "${id}" has changes that no gate has passed yet. Run 'ari check', fix what it reports, then 'ari done'. If you are stuck, run 'ari block ${id} --reason <question>' for a human.`,
  };
}

async function sessionDecision(workspace: ActiveWorkspace, at: string): Promise<HookDecision> {
  if (workspace.task === null) return ALLOW;
  journal(workspace, at, { detail: {}, type: "session" });
  const text = await taskContext(workspace.root, workspace.task.contract.id);
  return text.trim().length === 0 ? ALLOW : { kind: "context", text };
}

function journal(workspace: ActiveWorkspace, at: string, event: Omit<JournalEvent, "at" | "task">): void {
  if (workspace.task === null) return;
  appendJournal(workspace.state, { ...event, at, task: workspace.task.contract.id });
}

function readStopMarker(state: string): StopMarker | null {
  const path = join(state, STOP_MARKER_FILE);
  if (!existsSync(path)) return null;
  try {
    return stopMarkerSchema(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return null;
  }
}

function writeStopMarker(state: string, marker: StopMarker): void {
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, STOP_MARKER_FILE), `${JSON.stringify(marker)}\n`);
}
