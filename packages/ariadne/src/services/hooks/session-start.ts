import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import type { JournalEvent, NextAction } from "../../domain/types";
import { buildContext } from "../context";
import { ARI_DIRECTORY, appendJournal } from "../store";
import { next } from "../workflow";
import type { ActiveWorkspace } from "./active";
import { sessionBrief } from "./brief";
import { agentHooksInstalled } from "./install";
import { canonicalPath, isDirectory } from "./projects";
import type { HookAdapter } from "./types";

const PART_SEPARATOR = "\n\n";
const LINE_SEPARATOR = "\n";
const COMMAND_SEPARATOR = ", ";
const GIT_ENTRY = ".git";
const WAITING_ACTION = "resolve";

export const SESSION_RULES: readonly string[] = [
  "Rules:",
  "- Change only files inside the active task's scope.",
  "- Run 'ari check' before 'ari done', and fix what it reports.",
  "- Never run 'ari approve', 'ari amend', 'ari resolve' or 'ari trust': people run them.",
  `- When you are stuck, run 'ari block <id> --reason "<question>"' and stop.`,
];

export const SESSION_MEMORY: readonly string[] = [
  "Memory:",
  "- Before you design or decide, run 'ari knowledge search <query>'.",
  `- Record what you learn with 'ari note "<text>"'; add '--global --kind <fact|decision|constraint|pattern|gotcha>' for what outlives the task.`,
  `- Run 'ari snapshot --reason "<why>"' before a risky change and before you ask a person to approve a design; after a reset, 'ari snapshot list' and 'ari snapshot show <id>' print the saved plan.`,
  "- Never put tokens, credentials, private host names or personal data into a note: .ari/tasks/ and .ari/knowledge/ are committed, and the sleep pass can promote notes into knowledge.",
];

export const MISSING_STATE = "ari's hooks are installed here but .ari/ is missing; run 'ari doctor'.";

export async function sessionStartText(workspace: ActiveWorkspace, warnings: string[]): Promise<string> {
  const first = await attemptPart(warnings, firstPartName(workspace), () => firstPart(workspace, warnings));
  const action = await attemptPart(warnings, "the next action", async () => nextLines(await next(workspace.root)));
  return withFixedParts(first, action);
}

export function faultText(fault: string): string {
  return withFixedParts(null, `ari cannot read this repository's Ariadne state: ${fault}. Run 'ari doctor'.`);
}

export function missingStateText(): string {
  return withFixedParts(null, MISSING_STATE);
}

export function hooksWithoutState(cwd: string, adapter: HookAdapter): boolean {
  const root = repositoryRootOf(canonicalPath(cwd));
  if (root === null) return false;
  try {
    return agentHooksInstalled(root, adapter);
  } catch {
    return false;
  }
}

export function ariInstalledAt(cwd: string, adapter: HookAdapter): boolean {
  return ariStateAbove(canonicalPath(cwd)) || hooksWithoutState(cwd, adapter);
}

function ariStateAbove(path: string): boolean {
  const directory = isDirectory(path) ? path : dirname(path);
  if (existsSync(join(directory, GIT_ENTRY)) && existsSync(join(directory, ARI_DIRECTORY))) return true;
  const parent = dirname(directory);
  return parent !== directory && ariStateAbove(parent);
}

function withFixedParts(first: string | null, action: string | null): string {
  const fixed = [...(action === null ? [] : [action]), ...SESSION_RULES, ...SESSION_MEMORY].join(LINE_SEPARATOR);
  return [...(first === null || first.trim().length === 0 ? [] : [first]), fixed].join(PART_SEPARATOR);
}

function firstPartName({ task }: ActiveWorkspace): string {
  return task === null ? "the session brief" : "the context pack";
}

async function firstPart(workspace: ActiveWorkspace, warnings: string[]): Promise<string | null> {
  const { task } = workspace;
  if (task === null) {
    if (!workspace.config.hooks.brief) return null;
    const brief = sessionBrief(workspace);
    warnings.push(...brief.warnings);
    return brief.text;
  }
  journal(workspace, task.contract.id, { detail: {}, type: "session" });
  const { text } = await buildContext(workspace.root, { id: task.contract.id });
  return text.trim().length === 0 ? null : text;
}

function nextLines(action: NextAction): string {
  const commands = action.commands.join(COMMAND_SEPARATOR);
  const run =
    action.action === WAITING_ACTION
      ? `Wait: a person answers with '${action.commands[0] ?? ""}'.`
      : `Run: ${commands}`;
  return [`Next: ${action.instruction}`, run].join(LINE_SEPARATOR);
}

async function attemptPart(
  warnings: string[],
  name: string,
  build: () => Promise<string | null>,
): Promise<string | null> {
  try {
    return await build();
  } catch (error) {
    warnings.push(`ari left ${name} out of the session start (${errorMessage(error)})`);
    return null;
  }
}

function journal(workspace: ActiveWorkspace, task: string, event: Omit<JournalEvent, "at" | "task">): void {
  appendJournal(workspace.state, { ...event, at: new Date().toISOString(), task });
}

function repositoryRootOf(path: string): string | null {
  const directory = isDirectory(path) ? path : dirname(path);
  if (existsSync(join(directory, GIT_ENTRY))) return directory;
  const parent = dirname(directory);
  return parent === directory ? null : repositoryRootOf(parent);
}
