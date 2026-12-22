import { errorMessage } from "@r5n/cli-core";
import { refreshWhenStale } from "./refresh";

export function startUpdateRefresh(warnings: string[]): void {
  try {
    refreshWhenStale();
  } catch (error) {
    warnings.push(`ari could not start the update check (${errorMessage(error)})`);
  }
}
