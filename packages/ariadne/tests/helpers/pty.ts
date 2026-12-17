import { CLI_ENTRY, cliEnv } from "./cli";
import type { TestRepo } from "./git-repo";

export const ENTER = "\r";
export const DOWN = "\u001b[B";
export const ESCAPE = "\u001b";
export const CTRL_D = "\u0004";

export type PtyStep = { prompt: string; keys: readonly string[]; plain?: true };
export type PtyRun = { exitCode: number; transcript: string };

const COLUMNS = 80;
const ROWS = 24;
const PROMPT_TIMEOUT_MS = 10_000;
const POLL_INTERVAL_MS = 10;
const KEY_DELAY_MS = 40;
const EXIT_TIMEOUT_MS = 10_000;

export async function inPty(repo: TestRepo, argv: readonly string[], steps: readonly PtyStep[]): Promise<PtyRun> {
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
  const child = Bun.spawn([process.execPath, CLI_ENTRY, ...argv], {
    cwd: repo.root,
    env: { ...cliEnv(repo), TERM: "xterm-256color" },
    terminal,
  });
  try {
    for (const { keys, plain, prompt } of steps) {
      const deadline = Date.now() + PROMPT_TIMEOUT_MS;
      const shown = plain === true ? prompt : `◆  ${prompt}`;
      while (!Bun.stripANSI(pending).includes(shown)) {
        if (Date.now() > deadline) throw new Error(`Missing prompt '${prompt}': ${Bun.stripANSI(transcript)}`);
        await Bun.sleep(POLL_INTERVAL_MS);
      }
      pending = "";
      for (const key of keys) {
        terminal.write(key);
        await Bun.sleep(KEY_DELAY_MS);
      }
    }
    const timeout = setTimeout(() => child.kill(), EXIT_TIMEOUT_MS);
    try {
      return { exitCode: await child.exited, transcript: Bun.stripANSI(transcript) };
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
