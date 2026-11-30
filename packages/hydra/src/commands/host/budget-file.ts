import { Exit } from "@r5n/cli-core";
import { DEFAULT_BUDGET_PATH, type HostBudget, HostBudgetError, readHostBudget } from "../../host";

export function budgetPath(flag: string | undefined): string {
  return flag || DEFAULT_BUDGET_PATH;
}

export function readBudgetOrExit(path: string): HostBudget {
  try {
    return readHostBudget(path);
  } catch (error) {
    if (!(error instanceof HostBudgetError)) throw error;
    throw new Exit(error.message, "Fix the file, then run hydra host-budget check");
  }
}
