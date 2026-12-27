import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { SigningSetup } from "../decisions/git-signing";

export const PRESENCE_METHODS = ["key", "touch-id", "terminal"] as const;
export const STORED_PRESENCE_METHODS = ["key", "touch-id"] as const;

export type PresenceMethod = (typeof PRESENCE_METHODS)[number];
export type StoredPresenceMethod = (typeof STORED_PRESENCE_METHODS)[number];
export type PresenceChoice =
  | { method: "key"; setup: SigningSetup; requireVerified: boolean; pinned: string | null }
  | { method: "touch-id" }
  | { method: "terminal" };
export type PresenceRequest = { digest: string; reason: string; screen: string; kept: string };
export type PresenceResult = { method: PresenceMethod };

export const NOTHING_RECORDED = "nothing was recorded";

export const STORED_METHOD_NAMES: Record<StoredPresenceMethod, string> = {
  key: "a touch of your security key",
  "touch-id": "Touch ID",
};
const OTHER_METHODS =
  "Presence can be confirmed with a security key (an sk- key as user.signingkey in your global git config), with Touch ID on a Mac, or by a person in a terminal";

export function presenceUnavailable(
  method: StoredPresenceMethod | null,
  cause: string,
  kept: string = NOTHING_RECORDED,
  hint: string = OTHER_METHODS,
): Exit {
  const how = method === null ? "" : ` with ${STORED_METHOD_NAMES[method]}`;
  return new Exit(`Cannot confirm presence${how}: ${cause}, so ${kept}`, hint, FAILURE_EXIT_CODE, {
    tag: "ApprovePresenceUnavailable",
  });
}

export function presenceMissing(cause: string, kept: string = NOTHING_RECORDED): Exit {
  return new Exit(
    `The signature does not prove a touch of your security key: ${cause}, so ${kept}`,
    "Sign with a security key that requires a touch (not made with -O no-touch-required), touch it when it blinks, then run the command again",
    FAILURE_EXIT_CODE,
    { tag: "ApprovePresenceMissing" },
  );
}

export function notConfirmed(method: StoredPresenceMethod, cause: string, kept: string = NOTHING_RECORDED): Exit {
  return new Exit(
    `Presence was not confirmed with ${STORED_METHOD_NAMES[method]}: ${cause}, so ${kept}`,
    "Run the command again and confirm when asked",
    FAILURE_EXIT_CODE,
    { tag: "ApproveNotConfirmed" },
  );
}

export function agentTerminal(variable: string): Exit {
  return new Exit(
    `${variable} shows that an agent started this command, and an agent could press the key itself, so ${NOTHING_RECORDED}`,
    `A person runs the command in a terminal of their own, outside an agent's session. ${OTHER_METHODS}`,
    FAILURE_EXIT_CODE,
    { tag: "ApproveAgentTerminal" },
  );
}

export function needsTerminal(): Exit {
  return new Exit(
    "Confirming presence without a security key or Touch ID needs a terminal: stdin and stdout must both be terminals",
    `A person runs the command in a terminal. ${OTHER_METHODS}`,
    FAILURE_EXIT_CODE,
    { tag: "ApproveNeedsTerminal" },
  );
}
