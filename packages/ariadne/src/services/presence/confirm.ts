import { escapeHidden } from "../../domain/visible-text";
import { confirmWithKey } from "./challenge";
import { PRESENCE_PROVIDERS } from "./providers";
import { confirmAtTerminal } from "./terminal";
import type { TouchIdOutcome } from "./touch-id";
import {
  notConfirmed,
  type PresenceChoice,
  type PresenceRequest,
  type PresenceResult,
  presenceUnavailable,
} from "./types";

export const REASON_MAX_CHARS = 200;

const FURTHER_LINE = "\n    ";
const LINE_BREAKS = /\s*\n\s*/g;
const ELLIPSIS = "…";
const KEY_PROMPT = "Touch your security key once to confirm.";

export async function confirmPresence(choice: PresenceChoice, request: PresenceRequest): Promise<PresenceResult> {
  process.stderr.write(request.lines.map((line) => `${visibleLine(line)}\n`).join(""));
  switch (choice.method) {
    case "key":
      process.stderr.write(`${KEY_PROMPT}\n`);
      await confirmWithKey(choice.setup, request.digest, choice.requireVerified);
      return { method: "key" };
    case "touch-id":
      requireTouch(await PRESENCE_PROVIDERS.touchId.confirm(presenceReason(request.reason)));
      return { method: "touch-id" };
    case "terminal":
      await confirmAtTerminal();
      return { method: "terminal" };
  }
}

export function presenceReason(reason: string): string {
  const line = escapeHidden(reason.replace(LINE_BREAKS, " ").trim());
  return line.length <= REASON_MAX_CHARS ? line : `${line.slice(0, REASON_MAX_CHARS - ELLIPSIS.length)}${ELLIPSIS}`;
}

function requireTouch(outcome: TouchIdOutcome): void {
  switch (outcome.status) {
    case "confirmed":
      return;
    case "refused":
      throw notConfirmed("touch-id", outcome.detail);
    case "unavailable":
      throw presenceUnavailable("touch-id", outcome.detail);
  }
}

function visibleLine(line: string): string {
  return escapeHidden(line).replaceAll("\n", FURTHER_LINE);
}
