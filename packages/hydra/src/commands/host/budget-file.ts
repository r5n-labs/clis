import { exitOn } from "../../exit-on";
import { DEFAULT_BUDGET_PATH, type HostBudget, HostBudgetError, readHostBudget } from "../../host";

export function budgetPath(flag: string | undefined): string {
  return flag || DEFAULT_BUDGET_PATH;
}

export function readBudgetOrExit(path: string): HostBudget {
  return exitOn(HostBudgetError, "Fix the file, then run hydra host-budget check", () => readHostBudget(path));
}
