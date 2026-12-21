import { escapeHidden } from "../../domain/visible-text";
import { needsTerminal, notConfirmed } from "./types";

type LineState = { text: string; ended: "line" | "cancel" | null; after: number };

export const TERMINAL_PROMPT = "Record it? Type y or yes, then Return [y/N]: ";
export const DRAIN_MS = 50;
export const PASTE_GRACE_MS = 30;

const ACCEPTED: ReadonlySet<string> = new Set(["y", "yes"]);
const CARRIAGE_RETURN = 0x0d;
const LINE_FEED = 0x0a;
const BACKSPACE = 0x08;
const DELETE = 0x7f;
const INTERRUPT = 0x03;
const END_OF_INPUT = 0x04;
const FIRST_PRINTABLE = 0x20;
const LAST_PRINTABLE = 0x7e;
const ERASE = "\b \b";

export function hasTerminals(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

export async function confirmAtTerminal(): Promise<void> {
  if (!hasTerminals()) throw needsTerminal();
  const input = process.stdin;
  const state: LineState = { after: 0, ended: null, text: "" };
  let draining = true;
  let discarded = 0;
  let wake: () => void = () => undefined;
  const receive = (chunk: Buffer): void => {
    if (draining) {
      discarded += chunk.length;
      return;
    }
    for (const byte of chunk) readByte(state, byte);
    wake();
  };
  const ended = (): void => {
    state.ended ??= "cancel";
    wake();
  };
  input.setRawMode(true);
  input.on("data", receive);
  input.once("end", ended);
  input.once("error", ended);
  input.resume();
  try {
    await Bun.sleep(DRAIN_MS);
    draining = false;
    if (discarded > 0) process.stderr.write(`Discarded ${discarded} bytes typed before the prompt.\n`);
    process.stderr.write(TERMINAL_PROMPT);
    while (state.ended === null) {
      await new Promise<void>((settle) => {
        wake = settle;
      });
    }
    process.stderr.write("\n");
    await Bun.sleep(PASTE_GRACE_MS);
  } finally {
    input.off("data", receive);
    input.off("end", ended);
    input.off("error", ended);
    input.setRawMode(false);
    input.pause();
  }
  requireAccepted(state);
}

function readByte(state: LineState, byte: number): void {
  if (state.ended !== null) {
    state.after += 1;
    return;
  }
  if (byte === CARRIAGE_RETURN || byte === LINE_FEED) state.ended = "line";
  else if (byte === INTERRUPT || byte === END_OF_INPUT) state.ended = "cancel";
  else if (byte === BACKSPACE || byte === DELETE) erase(state);
  else append(state, byte);
}

function erase(state: LineState): void {
  if (state.text.length === 0) return;
  state.text = state.text.slice(0, -1);
  process.stderr.write(ERASE);
}

function append(state: LineState, byte: number): void {
  const character = String.fromCharCode(byte);
  state.text += character;
  if (byte >= FIRST_PRINTABLE && byte <= LAST_PRINTABLE) process.stderr.write(character);
}

function requireAccepted(state: LineState): void {
  if (state.ended === "cancel") throw notConfirmed("terminal", "the prompt was cancelled");
  if (state.after > 0) {
    throw notConfirmed("terminal", `more input followed the answer (${state.after} bytes), which looks like a paste`);
  }
  if (ACCEPTED.has(state.text.toLowerCase())) return;
  const answered =
    state.text.length === 0 ? "the answer was empty" : `the answer "${escapeHidden(state.text)}" is not y or yes`;
  throw notConfirmed("terminal", answered);
}
