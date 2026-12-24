import { homedir } from "node:os";
import { color } from "@r5n/cli-core";
import { escapeHidden } from "../domain/visible-text";
import { describeModel, type RoutingChoice } from "../services/agents/routing-setup";
import { ALLOWED_SIGNERS_PATH } from "../services/ari-paths";
import { fromInstallCheck } from "../services/doctor/result";
import { AGENT_KINDS, agentInfo, CHANGED_ACTIONS, INSTALL_AGENT_NAMES, KIND_LABELS } from "../services/install/planner";
import type { AgentReport, GitHooksReport } from "../services/install/report";
import { SIGNING_NAME, SIGNING_UPGRADE } from "../services/install/signing";
import type {
  AgentInfo,
  AgentKind,
  InstallAgent,
  InstallCheck,
  InstallState,
  TargetAction,
  TargetReport,
  TargetState,
} from "../services/install/types";
import { IMPORT_COMMAND } from "../services/memory-import/status";
import { pad, renderChecks } from "./doctor-render";

export type InstallReport = {
  root: string;
  agents: AgentReport[];
  gitHooks: GitHooksReport;
  check: boolean;
  dryRun: boolean;
  ok: boolean;
  upToDate: boolean;
  targets: TargetReport[];
  routing: RoutingChoice | null;
  scope: "project";
  warnings: { code: string; message: string; fix: string }[];
  checks: InstallCheck[];
  next: string[];
  resume: string[];
};

const MAX_WIDTH = 72;
const INSTALL_COMMAND = "ari install";
const UNINSTALL_COMMAND = "ari uninstall";
const UNDO_WIDTH = 44;
const RESUME_WIDTH = 28;
const MAX_UNDO_LINES = 8;
const KEPT_LINE = "Kept: .ari/ data, the AGENTS.md block, routing and trust";
const RESUME_NOTES: readonly (readonly [RegExp, string])[] = [
  [/^ari next$/, "what to do now"],
  [/^ari task$/, "every task and where it stands"],
  [/^ari task \S+ --start$/, "adopt a task that no worktree holds"],
  [/^ari context$/, "the context pack of the active task"],
  [/^ari memory --sleep --undo$/, "undo the last memory consolidation"],
  [/^ari memory --sleep$/, "consolidate memory, which is due"],
];
const AGENTS_BLOCK = "AGENTS.md block";
export const NEXT_COMMANDS = ['ari task --new "Describe the first task"', "ari next"];

export function nextCommands(importPending: boolean): string[] {
  return importPending ? [IMPORT_COMMAND, ...NEXT_COMMANDS] : [...NEXT_COMMANDS];
}

const NAME_WIDTH = 20;
const RESULT_WIDTH = 26;
const PATH_WIDTH = 13;
const CELL_WIDTH = 8;
export const ACTION_WIDTH = 11;
export const FILE_WIDTH = 34;
const VERSION_WIDTH = 12;
const VERSION_PATTERN = /\d+(?:\.\d+)+[\w.+-]*/;
const ELLIPSIS = "…";
const HOME_PREFIX = "~";
const CONFIG_FILE = ".ari/config.json";
const INDENT = "  ";
const MEMORY_LABEL = "auto memory";
const COLUMN_TITLES: Readonly<Record<AgentKind, string>> = { hooks: "Hooks" };
const LEGEND = `${color.green("✓")} installed  ${color.yellow("↑")} update  ${color.dim("·")} not installed  ${color.dim("–")} not supported`;

const PLAN_WORDS: Readonly<Record<TargetAction, string>> = {
  created: "create",
  failed: "fail",
  pending: "not run",
  skipped: "skip",
  unchanged: "unchanged",
  updated: "update",
};

export function statusText(state: InstallState, version: string): string {
  const setup = state.initialised
    ? `set up, pack ${state.pack ?? "basic"}`
    : `not set up yet (${color.yellow(".ari/config.json is missing")})`;
  const agentsMd = state.targets.find((target) => target.id === "agents-md");
  const head = [
    row("Repository", shortPath(state.root)),
    row("Ariadne", `${version} · ${setup}`),
    ...(agentsMd === undefined ? [] : [row("AGENTS.md", `${symbol(agentsMd)} ${AGENTS_BLOCK}`)]),
    ...routingRow(state),
    row("Git hooks", gitStatus(state)),
  ];
  const header = color.dim(
    [
      pad("Agent", NAME_WIDTH),
      pad("On PATH", PATH_WIDTH),
      ...AGENT_KINDS.map((kind) => pad(columnTitle(kind), CELL_WIDTH)),
    ].join(""),
  );
  const agents = INSTALL_AGENT_NAMES.map((agent) => agentRow(state, agentInfo(state, agent)));
  return [...head, "", header, ...agents, "", LEGEND].map(fitLine).join("\n");
}

export function planText(rows: readonly TargetReport[], state: InstallState, routing: RoutingChoice | null): string {
  const groups = new Map<string, string[]>();
  const skipped: string[] = [];
  for (const target of rows) {
    if (target.kind === "routing" || target.kind === "signing") continue;
    if (target.action === "skipped") {
      const reason = wrap(target.reason ?? "", MAX_WIDTH - INDENT.length * 2).map(
        (line) => `${INDENT}${INDENT}${color.dim(line)}`,
      );
      skipped.push(`${INDENT}${targetName(state, target)}`, ...reason);
      continue;
    }
    const group = groupName(state, target);
    groups.set(group, [...(groups.get(group) ?? []), planLine(target)]);
  }
  const lines = [...groups].flatMap(([group, entries]) => [color.bold(group), ...entries]);
  const routed = routing === null ? [] : routingLines(rows, routing);
  const skips = skipped.length === 0 ? [] : [color.bold("Skipped"), ...skipped];
  return [...lines, ...routed, ...signingLines(rows), ...skips].map(fitLine).join("\n");
}

export function resultLine(state: InstallState, rows: readonly TargetReport[]): string {
  const [first] = rows;
  if (first === undefined) return "";
  if (first.kind === "signing") {
    const action = rows.some((target) => CHANGED_ACTIONS.has(target.action)) ? "updated" : "unchanged";
    const files = rows.map((target) => target.file ?? "").join(", ");
    return fitLine(`${pad(SIGNING_NAME, RESULT_WIDTH)}${actionWord(action, false)}${files}`);
  }
  if (first.kind === "routing") {
    const changed = rows.filter((target) => CHANGED_ACTIONS.has(target.action)).map((target) => target.key ?? "");
    const action = changed.length === 0 ? "unchanged" : "updated";
    return fitLine(`${pad("Routing", RESULT_WIDTH)}${actionWord(action, false)}${changed.join(", ") || CONFIG_FILE}`);
  }
  const files = rows.map((target) => target.file ?? "").join(", ");
  return fitLine(`${pad(targetName(state, first), RESULT_WIDTH)}${actionWord(first.action, false)}${files}`);
}

export function checksText(checks: readonly InstallCheck[]): string {
  return checks
    .map((check) => {
      const mark = check.ok ? color.green("✓") : color.red("✗");
      const detail = check.ok ? color.dim(check.detail) : color.red(check.detail);
      return fitLine(`${mark} ${pad(check.name, NAME_WIDTH)}${detail}`);
    })
    .join("\n");
}

export function warningText(message: string, fix: string): string {
  const lines = [...wrap(message, MAX_WIDTH), ...wrap(fix, MAX_WIDTH).map((line) => color.dim(line))];
  return lines.join("\n");
}

export function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const next = line.length === 0 ? word : `${line} ${word}`;
      if (Bun.stringWidth(next) > width && line.length > 0) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line.length > 0) lines.push(line);
  }
  return lines;
}

export function summaryText(report: InstallReport): string {
  const counts = (["created", "updated", "unchanged", "skipped", "failed", "pending"] as const)
    .map((action) => [action, report.targets.filter((target) => target.action === action).length] as const)
    .filter(([, count]) => count > 0)
    .map(([action, count]) => `${count} ${action === "pending" ? "not run" : action}`);
  const failing = report.checks.filter((check) => !check.ok).length;
  const checks =
    report.checks.length === 0 ? [] : [`${report.checks.length - failing} of ${report.checks.length} checks passed`];
  return [counts.join(" · "), ...checks, "", color.bold("Next"), ...report.next.map((command) => `${INDENT}${command}`)]
    .map(fitLine)
    .join("\n");
}

export function undoLines(report: InstallReport): string[] {
  const seen = new Set<string>();
  const targets = report.targets.flatMap((row) => {
    if (row.undo === null || seen.has(row.undo)) return [];
    seen.add(row.undo);
    return [`${pad(row.undo, UNDO_WIDTH)}${undoLabel(row)}`];
  });
  if (targets.length === 0) return [];
  const more = targets.length - MAX_UNDO_LINES;
  return [
    `${pad(UNINSTALL_COMMAND, UNDO_WIDTH)}everything ari installed`,
    ...targets.slice(0, MAX_UNDO_LINES),
    ...(more > 0 ? [`and ${more} more: see "undo" in --json`] : []),
    KEPT_LINE,
  ].map(fitLine);
}

export function resumeLines(report: InstallReport): string[] {
  return report.resume.map((command) => fitLine(`${pad(command, RESUME_WIDTH)}${resumeNote(command)}`));
}

function undoLabel(row: TargetReport): string {
  if (row.kind === "git") return "git hooks";
  const label = row.kind === "hooks" ? KIND_LABELS[row.kind] : row.kind;
  return `${row.agent ?? ""} ${label}`.trim();
}

function resumeNote(command: string): string {
  return RESUME_NOTES.find(([pattern]) => pattern.test(command))?.[1] ?? "";
}

function followUp(report: InstallReport): string[] {
  const undo = undoLines(report);
  const resume = resumeLines(report);
  return [
    ...(undo.length === 0 ? [] : ["", "To undo", ...undo.map((line) => `${INDENT}${line}`)]),
    ...(resume.length === 0 ? [] : ["", "To get back to your tasks", ...resume.map((line) => `${INDENT}${line}`)]),
  ];
}

export function renderReport(report: InstallReport): string {
  const targets = report.targets.map((target) => {
    const signed = target.kind === "signing" && target.detail !== null ? [target.detail] : [];
    const name = escapeHidden(
      [target.agent, target.kind, target.key, ...signed].filter((part) => part !== null).join(" "),
    );
    const reason = target.reason === null ? "" : `: ${target.reason}`;
    const hint = target.hint === null ? "" : ` (${target.hint})`;
    return `${pad(target.action, ACTION_WIDTH)}${pad(target.file ?? "-", FILE_WIDTH)} ${name}${reason}${hint}`;
  });
  const warnings = report.warnings.flatMap((warning) => [`warning: ${warning.message}`, `  ${warning.fix}`]);
  const checks = report.check
    ? renderChecks(report.checks.map((check) => fromInstallCheck(check, INSTALL_COMMAND)))
    : report.checks.map(
        (check) =>
          `check ${check.ok ? "ok" : "FAILED"}: ${check.name}: ${check.detail}${check.hint === null ? "" : ` (${check.hint})`}`,
      );
  const status = report.check
    ? [checkVerdict(report)]
    : report.dryRun
      ? ["Dry run: nothing was written"]
      : report.upToDate
        ? ["Everything is up to date"]
        : [];
  const finished = report.ok && !report.dryRun;
  const next = finished ? report.next.map((command) => `next: ${command}`) : [];
  return [...targets, ...warnings, ...checks, ...status, ...next, ...(finished ? followUp(report) : [])].join("\n");
}

function checkVerdict(report: InstallReport): string {
  if (report.ok) return "Up to date: nothing would change and every check passed";
  return report.upToDate ? "Up to date, but a check failed" : "Not up to date";
}

export function targetName(state: InstallState, target: Pick<TargetReport, "agent" | "kind" | "file">): string {
  if (target.kind === "git") return "git hooks";
  if (target.kind === "config") return target.file === "AGENTS.md" ? AGENTS_BLOCK : "configuration";
  if (target.kind === "routing") return "routing";
  if (target.kind === "signing") return SIGNING_NAME;
  const label = target.agent === null ? "" : `${labelOf(state, target.agent)} `;
  return `${label}${target.kind === "memory" ? MEMORY_LABEL : KIND_LABELS[target.kind]}`;
}

function actionWord(action: TargetAction, planned: boolean): string {
  const word = pad(planned ? PLAN_WORDS[action] : action, ACTION_WIDTH);
  switch (action) {
    case "created":
      return color.green(word);
    case "updated":
      return color.yellow(word);
    case "failed":
      return color.red(word);
    case "unchanged":
    case "skipped":
    case "pending":
      return color.dim(word);
  }
}

export function fitLine(line: string): string {
  if (Bun.stringWidth(line) <= MAX_WIDTH) return line;
  return `${Bun.sliceAnsi(line, 0, MAX_WIDTH - 1)}${ELLIPSIS}`;
}

export function versionOf(info: AgentInfo): string {
  if (info.path === null) return "not found";
  const found = VERSION_PATTERN.exec(info.version ?? "")?.[0] ?? info.version ?? "found";
  return found.length > VERSION_WIDTH ? `${found.slice(0, VERSION_WIDTH - 1)}${ELLIPSIS}` : found;
}

function planLine(target: TargetReport): string {
  const what = detailOf(target);
  const reason = target.action === "failed" ? color.red(target.reason ?? "") : color.dim(what);
  return `${INDENT}${actionWord(target.action, true)}${pad(target.file ?? "", FILE_WIDTH)} ${reason}`;
}

function detailOf(target: TargetReport): string {
  if (target.kind === "memory") return `${target.key ?? ""} false`;
  return target.kind === "config" && target.file === "AGENTS.md" ? AGENTS_BLOCK : KIND_DETAILS[target.kind];
}

const KIND_DETAILS: Readonly<Record<Exclude<TargetReport["kind"], "memory">, string>> = {
  config: "configuration",
  git: "git hook",
  hooks: "hooks",
  routing: "routing",
  signing: SIGNING_NAME,
};

function signingLines(rows: readonly TargetReport[]): string[] {
  const changes = rows.filter((target) => target.kind === "signing");
  if (changes.length === 0) return [];
  const head = color.bold("Decision signing");
  const failed = changes.find((target) => target.action === "failed");
  const width = MAX_WIDTH - INDENT.length - ACTION_WIDTH;
  const labelled = (label: string, text: string, paint: (line: string) => string = (line) => line): string[] =>
    wrap(text, width).map((line, index) => `${INDENT}${index === 0 ? label : pad("", ACTION_WIDTH)}${paint(line)}`);
  if (failed !== undefined) return [head, ...labelled(actionWord("failed", true), failed.reason ?? "", color.red)];
  const signers = changes.find((target) => target.file === ALLOWED_SIGNERS_PATH);
  const key = labelled(pad("key", ACTION_WIDTH), escapeHidden(signers?.detail ?? ""));
  const signer =
    signers === undefined ? [] : [`${INDENT}${pad("signer", ACTION_WIDTH)}${escapeHidden(signers.key ?? "")}`, ...key];
  const files = changes.map((target) => `${INDENT}${actionWord(target.action, true)}${target.file ?? ""}`);
  const upgrade = wrap(SIGNING_UPGRADE, MAX_WIDTH - INDENT.length).map((line) => `${INDENT}${color.dim(line)}`);
  return [head, ...signer, ...files, ...upgrade];
}

function routingLines(rows: readonly TargetReport[], routing: RoutingChoice): string[] {
  const changes = rows.filter((target) => target.kind === "routing");
  const failed = changes.find((target) => target.action === "failed");
  const pending = changes.some((target) => target.action === "pending");
  const changed = (prefix: string): string[] =>
    changes
      .filter((target) => (target.key ?? "").startsWith(prefix) && CHANGED_ACTIONS.has(target.action))
      .map((target) => target.key ?? "");
  const added = changed("agents.");
  const set = [...changed("routing."), ...changed("review.")];
  const status =
    failed !== undefined
      ? [`${INDENT}${actionWord("failed", true)}${color.red(failed.reason ?? "")}`]
      : pending
        ? [`${INDENT}${actionWord("pending", true)}${CONFIG_FILE}`]
        : added.length + set.length === 0
          ? [`${INDENT}${actionWord("unchanged", true)}${CONFIG_FILE}`]
          : [
              ...(added.length === 0 ? [] : [`${INDENT}${color.green(pad("add", ACTION_WIDTH))}${added.join(", ")}`]),
              ...(set.length === 0 ? [] : [`${INDENT}${color.yellow(pad("set", ACTION_WIDTH))}${set.join(", ")}`]),
            ];
  return [
    `${color.bold("Routing")}  ${color.dim(CONFIG_FILE)}`,
    `${INDENT}${pad("tasks", ACTION_WIDTH)}${describeModel(routing.task)}`,
    `${INDENT}${pad("reviews", ACTION_WIDTH)}${describeModel(routing.review)}`,
    ...status,
  ];
}

function groupName(state: InstallState, target: TargetReport): string {
  if (target.agent !== null) return labelOf(state, target.agent);
  return target.kind === "git" ? "Git hooks" : "Repository";
}

function labelOf(state: InstallState, agent: string): string {
  return state.agents.find((info) => info.agent === agent)?.label ?? agent;
}

function agentRow(state: InstallState, info: AgentInfo): string {
  const found = info.path === null ? color.dim(pad("not found", PATH_WIDTH)) : pad(versionOf(info), PATH_WIDTH);
  const cells = AGENT_KINDS.map((kind) => pad(cell(state, info.agent, kind), CELL_WIDTH));
  return [pad(info.label, NAME_WIDTH), found, ...cells].join("");
}

function cell(state: InstallState, agent: InstallAgent, kind: AgentKind): string {
  if (!agentInfo(state, agent).kinds.includes(kind)) return color.dim("–");
  const found = state.targets.filter((target) => target.agent === agent && target.kind === kind);
  if (found.some((target) => target.problem !== null)) return color.red("!");
  const installed = found.filter((target) => target.status !== "missing");
  if (installed.length === 0) return color.dim("·");
  const pending = installed.some((target) => target.status === "outdated" || target.settingsPending === true);
  return pending ? color.yellow("↑") : color.green("✓");
}

function routingRow(state: InstallState): string[] {
  const { review, task } = state.routing;
  if (task === null && review === null) return [];
  const tasks = task === null ? "tasks: not set" : `tasks ${describeModel(task)}`;
  const reviews = review === null ? "reviews: not set" : `reviews ${describeModel(review)}`;
  return [row("Routing", tasks), row("", reviews)];
}

function gitStatus(state: InstallState): string {
  if (state.hookManager !== null) return color.dim(`managed by ${state.hookManager.name}`);
  const git = state.targets.find((target) => target.id === "git");
  if (git === undefined) return color.dim("·");
  if (git.problem !== null) return `${color.red("!")} ${git.problem.message}`;
  return `${symbol(git)} ${git.status === "missing" ? "not installed" : "pre-commit, pre-push"}`;
}

function symbol(target: TargetState): string {
  if (target.problem !== null) return color.red("!");
  if (target.status === "current") return color.green("✓");
  return target.status === "outdated" ? color.yellow("↑") : color.dim("·");
}

function columnTitle(kind: AgentKind): string {
  return COLUMN_TITLES[kind];
}

function row(label: string, value: string): string {
  return `${pad(label, ACTION_WIDTH + 1)}${value}`;
}

function shortPath(path: string): string {
  const home = homedir();
  return path === home || path.startsWith(`${home}/`) ? `${HOME_PREFIX}${path.slice(home.length)}` : path;
}
