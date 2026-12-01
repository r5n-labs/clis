import { stripVTControlCharacters } from "node:util";

export type CapturedOutput = { stderr: { toString(): string }; stdout: { toString(): string } };

const TAIL_LINES = 10;
const REDACTED = "[redacted]";

export function outputTail({ stderr, stdout }: CapturedOutput, secrets: readonly string[] = []): string | undefined {
  const text = [stderr.toString(), stdout.toString()].map(clean).find((stream) => stream.length > 0);
  if (!text) return undefined;
  const tail = text.split("\n").slice(-TAIL_LINES).join("\n");
  return secrets.filter(Boolean).reduce((masked, secret) => masked.replaceAll(secret, REDACTED), tail);
}

function clean(text: string): string {
  return stripVTControlCharacters(text).trim();
}
