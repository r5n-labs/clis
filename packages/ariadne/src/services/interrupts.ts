export type Cleanup = () => void | Promise<void>;

const SIGNAL_EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

type HandledSignal = keyof typeof SIGNAL_EXIT_CODES;

const SIGNALS = Object.keys(SIGNAL_EXIT_CODES) as HandledSignal[];
const HANDLERS: Record<HandledSignal, () => void> = {
  SIGHUP: () => interrupted("SIGHUP"),
  SIGINT: () => interrupted("SIGINT"),
  SIGTERM: () => interrupted("SIGTERM"),
};

const SIGNAL_GRACE_MS = 2000;

export const SIGNALLED_EXIT_CODES: readonly number[] = Object.values(SIGNAL_EXIT_CODES);

const cleanups: Cleanup[] = [];
const state = { interrupted: false };
const handled = Promise.withResolvers<void>();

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

export async function haltIfInterrupted(): Promise<void> {
  if (state.interrupted) await new Promise<never>(() => undefined);
}

export async function haltIfSignalled(exitCode: number | null): Promise<void> {
  const signalled = exitCode !== null && SIGNALLED_EXIT_CODES.includes(exitCode);
  if (signalled && !state.interrupted && cleanups.length > 0) {
    await Promise.race([handled.promise, Bun.sleep(SIGNAL_GRACE_MS)]);
  }
  await haltIfInterrupted();
}

function interrupted(signal: HandledSignal): void {
  if (state.interrupted) return;
  state.interrupted = true;
  handled.resolve();
  const exitCode = SIGNAL_EXIT_CODES[signal];
  const pending = cleanups.toReversed().flatMap((cleanup) => runCleanup(cleanup) ?? []);
  if (pending.length === 0) process.exit(exitCode);
  void Promise.all(pending).finally(() => process.exit(exitCode));
}

function runCleanup(cleanup: Cleanup): Promise<void> | null {
  try {
    const pending = cleanup();
    return pending instanceof Promise ? pending.catch(reportCleanupFailure) : null;
  } catch (error) {
    reportCleanupFailure(error);
    return null;
  }
}

export function reportCleanupFailure(error: unknown): void {
  const reason = error instanceof Error ? error.message : String(error);
  process.stderr.write(`ari could not clean up after an interrupt: ${reason}\n`);
}
