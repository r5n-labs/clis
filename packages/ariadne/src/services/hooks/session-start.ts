import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { errorMessage } from "@r5n/cli-core";
import type { JournalEvent, NextAction } from "../../domain/types";
import { buildContext } from "../context";
import { autoMemoryDecisionAt } from "../doctor/auto-memory";
import { importHint, importHintLines } from "../memory-import/status";
import { agentsMayStart } from "../presence/agents";
import { insideRun } from "../run-marker";
import { ALL_SETUP, runSetupProbes } from "../setup-check/check";
import { setupLine, setupNotice } from "../setup-check/text";
import type { SetupFinding } from "../setup-check/types";
import { appendJournal } from "../store";
import { needsTrust, trustedByEnvironment, trustStatus } from "../trust/status";
import { startUpdateRefresh } from "../update/session";
import { next } from "../workflow";
import type { ActiveWorkspace } from "./active";
import { sessionBrief } from "./brief";
import { agentHooksInstalled } from "./install";
import { canonicalPath, holdsProject, isDirectory } from "./projects";
import type { HookNotice, HookScope } from "./session-outcome";
import type { HookAdapter } from "./types";

export type SessionStart = { text: string; notice: HookNotice | null };

const PART_SEPARATOR = "\n\n";
const LINE_SEPARATOR = "\n";
const COMMAND_SEPARATOR = ", ";
const GIT_ENTRY = ".git";
const DONE_COMMAND = "ari done";
const STATE_RULE =
  "- Read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change files with your editor tool: the shell hook stops a command that can write and names ari's own files under .ari/.";
const USER_STATE_RULES: readonly string[] = [
  "- Read ari's state with 'ari task <id> --json', 'ari next --json', 'ari context', cat or jq, and change ari's files only as the stage asks.",
  "- No ari project hook guards this session: nothing stops a command or an edit, so keep to these rules yourself.",
];

const PEOPLE_RULE = "- Only people decide: never run 'ari approve' or 'ari memory --restore'.";

export const DIALOG_RULE =
  "- Only people decide, but on this machine you may open their confirmation: show the person the decision in your reply, run exactly 'ari approve --accept <code>' ('ari approve' lists the codes) and wait for their touch. Never run another form of 'ari approve', or 'ari memory --restore'.";

export const SESSION_RULES: readonly string[] = [
  "Rules:",
  "- Change only files inside the active task's scope.",
  STATE_RULE,
  "- Run 'ari check' before 'ari done', and fix what it reports.",
  PEOPLE_RULE,
  `- When you are stuck, run 'ari task <id> --block "<question>"'. File the answer that you suggest, or the reason for a changed contract, with 'ari propose', tell the person the one command that it prints, and stop.`,
];

export const SESSION_MEMORY: readonly string[] = [
  "Memory:",
  "- Before you design or decide, run 'ari memory --search <words>'.",
  `- Record what you learn with 'ari note "<text>"'; add '--global --kind <fact|decision|constraint|pattern|gotcha>' for what outlives the task.`,
  `- Run 'ari memory --snapshot --reason "<why>"' before a risky change and before you ask a person to approve a design; after a reset, 'ari memory --snapshots' and 'ari memory --snapshots <id>' print the saved plan.`,
  "- Never put tokens or credentials into a note, and put private host names and personal data only into 'ari note --local \"<text>\"', which stays in this clone: .ari/tasks/ and .ari/knowledge/ are committed, and the sleep pass can promote notes into knowledge.",
];

export const UNATTENDED_SESSION_RULES: readonly string[] = [
  "Rules:",
  "- This run is unattended: no person reads this session or answers questions in it.",
  "- Work only on the active task, inside its scope. Under .ari/, edit only the task's design, and its contract only when the stage asks for it.",
  STATE_RULE,
  "- When the stage's work is complete, stop: ari runs 'ari done' itself and sends you any failures.",
  `- When you need a person, run 'ari task <id> --block "<question>"', file the answer that you suggest, or the reason for a changed contract, with 'ari propose', put the one command that it prints into your final message for the person, and stop.`,
  "- Only people decide: never run 'ari approve', 'ari memory --restore' or 'ari uninstall'; they refuse during this run.",
];

export const USER_SESSION_RULES: readonly string[] = withUserStateRule(SESSION_RULES);

export const USER_UNATTENDED_SESSION_RULES: readonly string[] = withUserStateRule(UNATTENDED_SESSION_RULES);

export const MISSING_STATE = "ari's hooks are installed here but .ari/ is missing; run 'ari doctor'.";

export const UNTRUSTED_LINE =
  "Setup: this repository's .ari/config.json names commands that no person has trusted on this machine, so ari shows only its fixed rules here; do not run those commands, and leave the decision to trust them to a person who has read the file.";

export const USER_FAULT_LINE =
  "Setup: ari cannot read this repository's Ariadne state, so it shows only its fixed rules here; ask a person to run 'ari doctor'.";

export async function sessionStartText(workspace: ActiveWorkspace, warnings: string[]): Promise<string> {
  return (await sessionStart(workspace, null, warnings)).text;
}

export async function sessionStart(
  workspace: ActiveWorkspace,
  adapter: HookAdapter | null,
  warnings: string[],
  scope: HookScope = "project",
): Promise<SessionStart> {
  if (scope === "user" && untrusted(workspace)) return { notice: null, text: fixedText(UNTRUSTED_LINE, scope) };
  const first = await attemptPart(warnings, firstPartName(workspace), () => firstPart(workspace, warnings));
  const action = await attemptPart(warnings, "the next action", async () => nextLines(await next(workspace.root)));
  startUpdateRefresh(warnings);
  const setup = setupPart(workspace, adapter, warnings, scope);
  const line = setupLine(setup);
  const text = withFixedParts(first, action, importPart(workspace, warnings), line === null ? [] : [line], scope);
  return { notice: setupNotice(setup, workspace.root), text };
}

function untrusted({ config, root }: ActiveWorkspace): boolean {
  if (trustedByEnvironment()) return false;
  try {
    return needsTrust(trustStatus(root, config));
  } catch {
    return true;
  }
}

function setupPart(
  workspace: ActiveWorkspace,
  adapter: HookAdapter | null,
  warnings: string[],
  scope: HookScope,
): SetupFinding[] {
  if (insideRun()) return [];
  try {
    const input = { agent: adapter?.name ?? null, env: process.env, userCopy: scope === "user", workspace };
    return runSetupProbes(input, ALL_SETUP).findings;
  } catch (error) {
    warnings.push(`ari left the setup check out of the session start (${errorMessage(error)})`);
    return [];
  }
}

function importPart(workspace: ActiveWorkspace, warnings: string[]): string[] {
  if (insideRun()) return [];
  try {
    const input = { ...workspace, environment: process.env };
    const pending = importHint(
      input,
      () => autoMemoryDecisionAt(workspace.root, workspace.mainCheckout, process.env).off,
    );
    return pending === null ? [] : importHintLines(pending);
  } catch (error) {
    warnings.push(`ari left the import hint out (${errorMessage(error)})`);
    return [];
  }
}

export function faultText(fault: string, scope: HookScope = "project"): string {
  if (scope === "user") return fixedText(USER_FAULT_LINE, scope);
  return withFixedParts(null, `ari cannot read this repository's Ariadne state: ${fault}. Run 'ari doctor'.`);
}

export function missingStateText(scope: HookScope = "project"): string {
  return scope === "user" ? fixedText(USER_FAULT_LINE, scope) : withFixedParts(null, MISSING_STATE);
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

export function ariStateAbove(path: string): boolean {
  const directory = isDirectory(path) ? path : dirname(path);
  if (holdsProject(directory)) return true;
  const parent = dirname(directory);
  return parent !== directory && ariStateAbove(parent);
}

export function sessionRules(
  environment: NodeJS.ProcessEnv = process.env,
  scope: HookScope = "project",
): readonly string[] {
  const user = scope === "user";
  if (insideRun(environment)) return user ? USER_UNATTENDED_SESSION_RULES : UNATTENDED_SESSION_RULES;
  const rules = user ? USER_SESSION_RULES : SESSION_RULES;
  return agentsMayStart() ? rules.map((rule) => (rule === PEOPLE_RULE ? DIALOG_RULE : rule)) : rules;
}

function withUserStateRule(rules: readonly string[]): readonly string[] {
  return rules.flatMap((rule) => (rule === STATE_RULE ? USER_STATE_RULES : [rule]));
}

function fixedText(line: string, scope: HookScope): string {
  return [line, ...sessionRules(process.env, scope)].join(LINE_SEPARATOR);
}

function withFixedParts(
  first: string | null,
  action: string | null,
  imports: readonly string[] = [],
  setup: readonly string[] = [],
  scope: HookScope = "project",
): string {
  const rules = sessionRules(process.env, scope);
  const fixed = [...(action === null ? [] : [action]), ...setup, ...rules, ...SESSION_MEMORY, ...imports].join(
    LINE_SEPARATOR,
  );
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
  return [`Next: ${action.instruction}`, actionLine(action)].join(LINE_SEPARATOR);
}

function actionLine(action: NextAction): string {
  if (action.action === "resolve") {
    return `Wait: a person answers. Suggest an answer with 'ari propose ${action.task ?? ""} --answer "<text>"', and tell them the one command that it prints.`;
  }
  if (action.action === "wait") {
    return `Wait: ask a person to run 'ari approve ${action.task ?? ""}' for stage ${action.stage ?? ""}.`;
  }
  const commands = insideRun() ? action.commands.filter((command) => command !== DONE_COMMAND) : action.commands;
  return `Run: ${commands.join(COMMAND_SEPARATOR)}`;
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

export function repositoryRootOf(path: string): string | null {
  const directory = isDirectory(path) ? path : dirname(path);
  if (existsSync(join(directory, GIT_ENTRY))) return directory;
  const parent = dirname(directory);
  return parent === directory ? null : repositoryRootOf(parent);
}
