export type Cleanup = () => void | Promise<void>;

const SIGNAL_EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

type HandledSignal = keyof typeof SIGNAL_EXIT_CODES;

const SIGNALS = Object.keys(SIGNAL_EXIT_CODES) as HandledSignal[];
const HANDLERS: Record<HandledSignal, () => void> = {
  SIGHUP: () => interrupted("SIGHUP"),
  SIGINT: () => interrupted("SIGINT"),
  SIGTERM: () => interrupted("SIGTERM"),
};

const cleanups: Cleanup[] = [];
const state = { interrupted: false };

export function onInterrupt(cleanup: Cleanup): () => void {
  if (cleanups.length === 0) for (const signal of SIGNALS) process.on(signal, HANDLERS[signal]);
  cleanups.push(cleanup);
  return () => {
    const index = cleanups.indexOf(cleanup);
    if (index === -1) return;
    cleanups.splice(index, 1);
    if (cleanups.length === 0) for (const signal of SIGNALS) process.off(signal, HANDLERS[signal]);
  };
}

export function isInterrupted(): boolean {
  return state.interrupted;
}

function interrupted(signal: HandledSignal): void {
  if (state.interrupted) return;
  state.interrupted = true;
  const exitCode = SIGNAL_EXIT_CODES[signal];
  const pending = cleanups.toReversed().flatMap((cleanup) => runCleanup(cleanup) ?? []);
  if (pending.length === 0) process.exit(exitCode);
  void Promise.all(pending).finally(() => process.exit(exitCode));
}

function runCleanup(cleanup: Cleanup): Promise<void> | null {
  try {
    const pending = cleanup();
    return pending instanceof Promise ? pending.catch(reportFailure) : null;
  } catch (error) {
    reportFailure(error);
    return null;
  }
}

function reportFailure(error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  process.stderr.write(`ari could not clean up after an interrupt: ${reason}\n`);
}
