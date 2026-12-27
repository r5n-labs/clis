import { appendFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Exit } from "@r5n/cli-core";
import { PRESENCE_PROVIDERS } from "../../src/services/presence/providers";
import type { TouchIdOutcome, TouchIdProvider } from "../../src/services/presence/touch-id";

export const TEST_PRESENCES = ["accept", "cancel", "hold", "unavailable"] as const;

export type TestPresence = (typeof TEST_PRESENCES)[number];

export const TEST_PRESENCE_VARIABLE = "ARI_TEST_PRESENCE";
export const TEST_REASONS_VARIABLE = "ARI_TEST_PRESENCE_REASONS";
export const TEST_ACCOUNT_HOME_VARIABLE = "ARI_TEST_ACCOUNT_HOME";
export const TEST_UNAVAILABLE = "the test has no Touch ID";
export const TEST_CANCELLED = "the test cancelled the dialog";
export const HOLD_MARKER = "[the test holds the Touch ID dialog open]";
export const HOLD_ACCEPT = "accept";
export const PROBE_DIGEST = "probe-digest";
export const PROBE_REASON = "approve the design stage of ari task probe";
export const PROBE_KEPT = "the probe kept everything";
export const PROBE_SCREEN = "Approve the design stage of probe? [y/N] ";
export const PROBE_ENTRY = join(import.meta.dir, "presence-probe.ts");

const CONFIRMED: TouchIdOutcome = { status: "confirmed" };
const CANCELLED: TouchIdOutcome = { detail: TEST_CANCELLED, status: "refused" };
const OUTCOMES: Record<TestPresence, () => Promise<TouchIdOutcome>> = {
  accept: async () => CONFIRMED,
  cancel: async () => CANCELLED,
  hold: heldOutcome,
  unavailable: async () => ({ detail: TEST_UNAVAILABLE, status: "unavailable" }),
};

export function fakeTouchId(
  presence: TestPresence,
  asked: (reason: string) => void = () => undefined,
): TouchIdProvider {
  return {
    available: async () =>
      presence === "unavailable" ? { available: false, detail: TEST_UNAVAILABLE } : { available: true },
    confirm: (reason) => {
      asked(reason);
      return OUTCOMES[presence]();
    },
  };
}

export function applyTestPresence(): void {
  const named = process.env[TEST_PRESENCE_VARIABLE];
  const presence = TEST_PRESENCES.find((name) => name === named);
  if (presence === undefined) {
    throw new Error(`${TEST_PRESENCE_VARIABLE} must be one of ${TEST_PRESENCES.join(", ")}, not ${named}`);
  }
  setTestAccountHome();
  const log = process.env[TEST_REASONS_VARIABLE];
  PRESENCE_PROVIDERS.touchId = fakeTouchId(presence, (reason) => {
    if (log !== undefined) appendFileSync(log, `${JSON.stringify(reason)}\n`);
  });
}

export function setTestAccountHome(): void {
  PRESENCE_PROVIDERS.accountHome = () => {
    const home = process.env[TEST_ACCOUNT_HOME_VARIABLE] ?? process.env.HOME ?? "";
    return home === "" ? null : home;
  };
}

async function heldOutcome(): Promise<TouchIdOutcome> {
  process.stderr.write(`${HOLD_MARKER}\n`);
  const reader = createInterface({ input: process.stdin, terminal: false });
  const line = await new Promise<string | null>((settle) => {
    reader.once("line", settle);
    reader.once("close", () => settle(null));
  });
  reader.close();
  process.stdin.pause();
  return line === HOLD_ACCEPT ? CONFIRMED : CANCELLED;
}

export async function rejectedWith(promise: Promise<unknown>, tag: string): Promise<Exit> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof Exit && error._tag === tag) return error;
    throw error;
  }
  throw new Error(`Expected an Exit tagged ${tag}, but the promise resolved`);
}
