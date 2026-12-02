import type { InstallCheck, InstallState, TargetReport } from "../services/install/types";
import { targetName } from "./install-render";

export type RerunFlags = {
  agent?: string;
  gitHooks?: boolean;
  hooks?: boolean;
  init?: boolean;
  mcp?: boolean;
  pack?: string;
  reviewAgent?: string;
  reviewModel?: string;
  scope?: string;
  skills?: boolean;
  taskAgent?: string;
  taskModel?: string;
};

const PLAN_CHECK = "install plan";
const CHANGING: ReadonlySet<string> = new Set(["created", "updated"]);
const PLAIN_WORD = /^[\w@%+=:,./-]+$/;
const LISTED_TARGETS = 6;

export function planDrift(state: InstallState, rows: readonly TargetReport[], flags: RerunFlags): InstallCheck | null {
  const changing = rows.filter((row) => CHANGING.has(row.action));
  if (changing.length === 0) return null;
  const names = [...new Set(changing.map((row) => targetName(state, row)))];
  const shown = names.slice(0, LISTED_TARGETS).join(", ");
  const more = names.length > LISTED_TARGETS ? ` and ${names.length - LISTED_TARGETS} more` : "";
  return {
    detail: `${changing.length} file(s) would change: ${shown}${more}`,
    hint: rerunCommand(flags),
    name: PLAN_CHECK,
    ok: false,
  };
}

export function rerunCommand(flags: RerunFlags): string {
  const options: [string, string | boolean | undefined][] = [
    ["--init", flags.init],
    ["--pack", flags.pack],
    ["--agent", flags.agent],
    ["--hooks", flags.hooks],
    ["--mcp", flags.mcp],
    ["--skills", flags.skills],
    ["--git-hooks", flags.gitHooks],
    ["--scope", flags.scope],
    ["--task-agent", flags.taskAgent],
    ["--task-model", flags.taskModel],
    ["--review-agent", flags.reviewAgent],
    ["--review-model", flags.reviewModel],
  ];
  const given = options.flatMap(([name, value]) => {
    if (value === undefined || value === false) return [];
    return value === true ? [name] : [`${name} ${shellWord(value)}`];
  });
  return ["ari install", ...given, "--yes"].join(" ");
}

function shellWord(value: string): string {
  return PLAIN_WORD.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}
