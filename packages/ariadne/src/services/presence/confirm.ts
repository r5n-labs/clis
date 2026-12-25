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

const LINE_BREAKS = /\s*\n\s*/g;
const ELLIPSIS = "…";

export async function confirmPresence(choice: PresenceChoice, request: PresenceRequest): Promise<PresenceResult> {
  switch (choice.method) {
    case "key":
      process.stderr.write(request.screen);
      await confirmWithKey(choice.setup, request.digest, choice.requireVerified, request.kept);
      return { method: "key" };
    case "touch-id":
      process.stderr.write(request.screen);
      requireTouch(await PRESENCE_PROVIDERS.touchId.confirm(presenceReason(request.reason)), request.kept);
      return { method: "touch-id" };
    case "terminal":
      await confirmAtTerminal(request.screen, request.kept);
      return { method: "terminal" };
  }
}

export function presenceReason(reason: string): string {
  const line = escapeHidden(reason.replace(LINE_BREAKS, " ").trim());
  return line.length <= REASON_MAX_CHARS ? line : `${line.slice(0, REASON_MAX_CHARS - ELLIPSIS.length)}${ELLIPSIS}`;
}

function requireTouch(outcome: TouchIdOutcome, kept: string): void {
  switch (outcome.status) {
    case "confirmed":
      return;
    case "refused":
      throw notConfirmed("touch-id", outcome.detail, kept);
    case "unavailable":
      throw presenceUnavailable("touch-id", outcome.detail, kept);
  }
}
