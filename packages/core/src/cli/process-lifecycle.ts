import { documentWritten, finishOutput, sealOutput } from "../runtime";
import { renderFailure } from "./failure";

const STALLED_READER_LIMIT_MS = 500;
const UNFINISHED_MESSAGE = "The command stopped before it finished because nothing was left for it to wait for";

export type ProcessLifecycle = { settle(): void; exit(code: number): Promise<never> };

type State = { ending: Promise<never> | undefined; failed: boolean; settled: boolean };

export function superviseProcess({ json }: { json: boolean }): ProcessLifecycle {
  const state: State = { ending: undefined, failed: false, settled: false };

  const exit = (code: number, limitMs?: number): Promise<never> => {
    state.ending ??= drainAndExit(code, limitMs);
    return state.ending;
  };
  const fail = (error: unknown): void => {
    if (state.failed || state.ending) return;
    state.failed = true;
    const code = renderFailure(error, { json: json && !documentWritten() });
    sealOutput();
    void exit(code, state.settled ? undefined : STALLED_READER_LIMIT_MS);
  };

  process.on("uncaughtException", fail);
  process.on("unhandledRejection", fail);
  process.on("beforeExit", () => {
    if (!state.settled) fail(new Error(UNFINISHED_MESSAGE));
  });

  return {
    exit: (code) => exit(code),
    settle() {
      state.settled = true;
    },
  };
}

async function drainAndExit(code: number, limitMs: number | undefined): Promise<never> {
  process.exitCode = code;
  await finishOutput(limitMs);
  process.exit(code);
}
