import { renderScreen, type ScreenSize } from "@r5n/cli-core/testing";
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
export type PtyRun = { exitCode: number; modeKept: boolean; screens: string[][]; transcript: string };

const SIZE: ScreenSize = { columns: 80, rows: 24 };
const FRAME_END = "\n└";
const PROMPT_TIMEOUT_MS = 10_000;
const POLL_INTERVAL_MS = 10;
const KEY_DELAY_MS = 40;
const EXIT_TIMEOUT_MS = 10_000;

export async function inPty(
  repo: TestRepo,
  argv: readonly string[],
  steps: readonly PtyStep[],
  env: Record<string, string> = {},
  size: ScreenSize = SIZE,
): Promise<PtyRun> {
  const decoder = new TextDecoder();
  const screens: string[][] = [];
  let pending = "";
  let transcript = "";
  const terminal = new Bun.Terminal({
    cols: size.columns,
    data(_terminal, data) {
      const chunk = decoder.decode(data, { stream: true });
      pending += chunk;
      transcript += chunk;
    },
    rows: size.rows,
  });
  const mode = terminal.localFlags;
  const child = Bun.spawn([process.execPath, entryOf(argv), ...argv], {
    cwd: repo.root,
    env: { ...cliEnv(repo), TERM: "xterm-256color", ...env },
    terminal,
  });
  try {
    for (const step of steps) {
      const deadline = Date.now() + PROMPT_TIMEOUT_MS;
      while (!isDrawn(step, Bun.stripANSI(pending))) {
        if (Date.now() > deadline) throw new Error(`Missing ${JSON.stringify(step)}: ${Bun.stripANSI(transcript)}`);
        await Bun.sleep(POLL_INTERVAL_MS);
      }
      screens.push(renderScreen(transcript, size));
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
      const modeKept = terminal.localFlags === mode;
      screens.push(renderScreen(transcript, size));
      return { exitCode, modeKept, screens, transcript: Bun.stripANSI(transcript) };
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    child.kill();
    terminal.close();
  }
}

function isDrawn(step: PtyStep, shown: string): boolean {
  if (!("prompt" in step)) return shown.includes(step.shown);
  const start = shown.indexOf(`◆  ${step.prompt}`);
  return start >= 0 && shown.includes(FRAME_END, start);
}

export function widestLine(transcript: string): number {
  return Math.max(...transcript.split(/\r?\n|\r/).map((line) => Bun.stringWidth(line)));
}
