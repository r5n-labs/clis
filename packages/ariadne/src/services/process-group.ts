const NOTHING_TO_SIGNAL: readonly (string | undefined)[] = ["ESRCH", "EPERM"];

export function signalGroup(leader: number, signal: NodeJS.Signals): void {
  try {
    process.kill(-leader, signal);
  } catch (error) {
    if (!NOTHING_TO_SIGNAL.includes((error as NodeJS.ErrnoException).code)) throw error;
  }
}
