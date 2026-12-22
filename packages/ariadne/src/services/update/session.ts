import { errorMessage } from "@r5n/cli-core";
import { sessionLine, updateNotice } from "./notice";
import { refreshWhenStale } from "./refresh";

export function sessionUpdateLines(current: string, warnings: string[]): string[] {
  try {
    refreshWhenStale();
  } catch (error) {
    warnings.push(`ari could not start the update check (${errorMessage(error)})`);
  }
  try {
    const notice = updateNotice(current);
    return notice === null ? [] : [sessionLine(notice)];
  } catch (error) {
    warnings.push(`ari left the update notice out (${errorMessage(error)})`);
    return [];
  }
}
