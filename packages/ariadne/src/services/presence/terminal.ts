import { Cancel } from "@r5n/cli-core";
import { onInterrupt } from "../interrupts";
import { needsTerminal } from "./types";

const YES_KEYS: ReadonlySet<string> = new Set(["y", "Y"]);
const TYPE_AHEAD_MS = 100;
const PRINTABLE_KEY = /^\P{C}$/u;

export function hasTerminals(): boolean {
  return process.stdin.isTTY === true && process.stdout.isTTY === true;
}

export async function confirmAtTerminal(screen: string, kept: string): Promise<void> {
  if (!hasTerminals()) throw needsTerminal();
  const key = await askForKey(screen);
  process.stderr.write(`${key !== null && PRINTABLE_KEY.test(key) ? key : ""}\n`);
  if (key !== null && YES_KEYS.has(key)) return;
  const message = `Not confirmed, so ${kept}`;
  process.stderr.write(`${message}\n`);
  throw new Cancel(message);
}

async function askForKey(screen: string): Promise<string | null> {
  const input = process.stdin;
  const raw = input.isTTY === true && typeof input.setRawMode === "function";
  const restore = (): void => {
    if (raw) input.setRawMode(false);
  };
  const settled = onInterrupt(restore);
  try {
    if (raw) {
      input.setRawMode(true);
      await discardTypeAhead(input);
    }
    const pressed = readKey(input);
    process.stderr.write(screen);
    return await pressed;
  } finally {
    restore();
    input.pause();
    settled();
  }
}

async function discardTypeAhead(input: NodeJS.ReadStream): Promise<void> {
  const discard = (): void => undefined;
  input.on("data", discard);
  await Bun.sleep(TYPE_AHEAD_MS);
  input.off("data", discard);
}

async function readKey(input: NodeJS.ReadStream): Promise<string | null> {
  if (input.readableEnded) return null;
  return await new Promise((settle) => {
    const finish = (key: string | null): void => {
      input.off("data", pressed);
      input.off("end", ended);
      input.off("error", ended);
      settle(key);
    };
    const pressed = (chunk: Buffer | string): void => finish(String(chunk));
    const ended = (): void => finish(null);
    input.on("data", pressed);
    input.once("end", ended);
    input.once("error", ended);
    input.resume();
  });
}
