import type { InstallFlags } from "../services/install/answers";
import { CHANGED_ACTIONS } from "../services/install/planner";
import type { InstallCheck, InstallState, TargetReport } from "../services/install/types";
import { targetName } from "./install-render";

const PLAN_CHECK = "install plan";
const PLAIN_WORD = /^[\w@%+=:,./-]+$/;
const LISTED_TARGETS = 6;

export function planDrift(
  state: InstallState,
  rows: readonly TargetReport[],
  flags: InstallFlags,
): InstallCheck | null {
  const changing = rows.filter((row) => CHANGED_ACTIONS.has(row.action));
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

function rerunCommand(flags: InstallFlags): string {
  const options: [string, string | boolean | undefined][] = [
    ["--pack", flags.pack],
    ["--agent", flags.agent],
    ["--hooks", flags.hooks],
    ["--git-hooks", flags.gitHooks],
    ["--run-setup", flags.runSetup],
    ["--task-agent", flags.taskAgent],
    ["--task-model", flags.taskModel],
    ["--review-agent", flags.reviewAgent],
    ["--review-model", flags.reviewModel],
    ["--signing", flags.signing],
  ];
  const given = options.flatMap(([name, value]) => {
    if (value === undefined || value === false) return [];
    return value === true ? [name] : [`${name} ${shellWord(value)}`];
  });
  return ["ari install", ...given, ...(flags.signing === true ? [] : ["--yes"])].join(" ");
}

function shellWord(value: string): string {
  return PLAIN_WORD.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
}
