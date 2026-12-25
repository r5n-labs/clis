import { cliEnv, entryOf } from "./cli";
import type { TestRepo } from "./git-repo";

export const ENTER = "\r";
export const DOWN = "\u001b[B";
export const ESCAPE = "\u001b";
export const CTRL_D = "\u0004";
export const CTRL_C = "\u0003";

export type PtyStep = ({ prompt: string } | { shown: string }) & {
  keys: readonly string[];
  act?: () => void;
  signal?: NodeJS.Signals;
};
export type PtyRun = { exitCode: number; modeKept: boolean; transcript: string };

const COLUMNS = 80;
const ROWS = 24;
const PROMPT_TIMEOUT_MS = 10_000;
const POLL_INTERVAL_MS = 10;
const KEY_DELAY_MS = 40;
const EXIT_TIMEOUT_MS = 10_000;

export async function inPty(
  repo: TestRepo,
  argv: readonly string[],
  steps: readonly PtyStep[],
  env: Record<string, string> = {},
): Promise<PtyRun> {
  let pending = "";
  let transcript = "";
  const terminal = new Bun.Terminal({
    cols: COLUMNS,
    data(_terminal, data) {
      const chunk = new TextDecoder().decode(data);
      pending += chunk;
      transcript += chunk;
    },
    rows: ROWS,
  });
  const mode = terminal.localFlags;
  const child = Bun.spawn([process.execPath, entryOf(argv), ...argv], {
    cwd: repo.root,
    env: { ...cliEnv(repo), TERM: "xterm-256color", ...env },
    terminal,
  });
  try {
    for (const step of steps) {
      const awaited = "prompt" in step ? `◆  ${step.prompt}` : step.shown;
      const deadline = Date.now() + PROMPT_TIMEOUT_MS;
      while (!Bun.stripANSI(pending).includes(awaited)) {
        if (Date.now() > deadline) throw new Error(`Missing '${awaited}': ${Bun.stripANSI(transcript)}`);
        await Bun.sleep(POLL_INTERVAL_MS);
      }
      pending = "";
      step.act?.();
      for (const key of step.keys) {
        terminal.write(key);
        await Bun.sleep(KEY_DELAY_MS);
      }
      if (step.signal !== undefined) child.kill(step.signal);
    }
    const timeout = setTimeout(() => child.kill(), EXIT_TIMEOUT_MS);
    try {
      const exitCode = await child.exited;
      return { exitCode, modeKept: terminal.localFlags === mode, transcript: Bun.stripANSI(transcript) };
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    child.kill();
    terminal.close();
  }
}

export function widestLine(transcript: string): number {
  return Math.max(...transcript.split(/\r?\n|\r/).map((line) => Bun.stringWidth(line)));
}
