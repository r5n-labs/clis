import { Exit, FAILURE_EXIT_CODE } from "@r5n/cli-core";
import type { SigningSetup } from "../decisions/git-signing";

export const PRESENCE_METHODS = ["key", "touch-id", "terminal"] as const;
export const STORED_PRESENCE_METHODS = ["key", "touch-id"] as const;

export type PresenceMethod = (typeof PRESENCE_METHODS)[number];
export type StoredPresenceMethod = (typeof STORED_PRESENCE_METHODS)[number];
export type PresenceChoice =
  | { method: "key"; setup: SigningSetup; requireVerified: boolean }
  | { method: "touch-id" }
  | { method: "terminal" };
export type PresenceRequest = { digest: string; reason: string; lines: readonly string[] };
export type PresenceResult = { method: PresenceMethod };

const NOTHING_RECORDED = "nothing was recorded";
const METHOD_NAMES: Record<PresenceMethod, string> = {
  key: "a touch of your security key",
  "touch-id": "Touch ID",
  terminal: "a y/N line in a terminal",
};
const OTHER_METHODS =
  "Presence can be confirmed with a security key (an sk- key as user.signingkey in your global git config), with Touch ID on a Mac, or by a person in a terminal";

export function methodName(method: PresenceMethod): string {
  return METHOD_NAMES[method];
}

export function presenceUnavailable(method: PresenceMethod | null, cause: string): Exit {
  const how = method === null ? "" : ` with ${methodName(method)}`;
  return new Exit(`Cannot confirm presence${how}: ${cause}, so ${NOTHING_RECORDED}`, OTHER_METHODS, FAILURE_EXIT_CODE, {
    tag: "ApprovePresenceUnavailable",
  });
}

export function presenceMissing(cause: string): Exit {
  return new Exit(
    `The signature does not prove a touch of your security key: ${cause}, so ${NOTHING_RECORDED}`,
    "Sign with a security key that requires a touch (not made with -O no-touch-required), touch it when it blinks, then run the command again",
    FAILURE_EXIT_CODE,
    { tag: "ApprovePresenceMissing" },
  );
}

export function notConfirmed(method: PresenceMethod, cause: string): Exit {
  return new Exit(
    `Presence was not confirmed with ${methodName(method)}: ${cause}, so ${NOTHING_RECORDED}`,
    "Run the command again and confirm when asked",
    FAILURE_EXIT_CODE,
    { tag: "ApproveNotConfirmed" },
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
