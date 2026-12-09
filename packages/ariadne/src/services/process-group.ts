import { errorCode } from "@r5n/cli-core";

const NOTHING_TO_SIGNAL: readonly (string | undefined)[] = ["ESRCH", "EPERM"];

export function signalGroup(leader: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-leader, signal);
  } catch (error) {
    if (!NOTHING_TO_SIGNAL.includes(errorCode(error))) throw error;
  }
}

export function groupAlive(leader: number): boolean {
  try {
    process.kill(-leader, 0);
    return true;
  } catch (error) {
    return errorCode(error) !== "ESRCH";
  }
}
