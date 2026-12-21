import { join } from "node:path";
import { Exit } from "@r5n/cli-core";
import { PRESENCE_PROVIDERS } from "../../src/services/presence/providers";
import type { TouchIdOutcome, TouchIdProvider } from "../../src/services/presence/touch-id";

export type TestPresence = "accept" | "cancel" | "unavailable";

export const TEST_PRESENCE_VARIABLE = "ARI_TEST_PRESENCE";
export const TEST_UNAVAILABLE = "the test has no Touch ID";
export const TEST_CANCELLED = "the test cancelled the dialog";
export const PROBE_DIGEST = "probe-digest";
export const PROBE_REASON = "ari: approve 1 in probe";
export const PROBE_LINE = "Approve stage design of probe.";
export const PROBE_ENTRY = join(import.meta.dir, "presence-probe.ts");

const OUTCOMES: Record<TestPresence, TouchIdOutcome> = {
  accept: { status: "confirmed" },
  cancel: { detail: TEST_CANCELLED, status: "refused" },
  unavailable: { detail: TEST_UNAVAILABLE, status: "unavailable" },
};

export function fakeTouchId(presence: TestPresence, reasons: string[] = []): TouchIdProvider {
  const outcome = OUTCOMES[presence];
  return {
    available: async () =>
      presence === "unavailable" ? { available: false, detail: TEST_UNAVAILABLE } : { available: true },
    confirm: async (reason) => {
      reasons.push(reason);
      return outcome;
    },
  };
}

export function applyTestPresence(): void {
  const presence = process.env[TEST_PRESENCE_VARIABLE];
  if (presence !== "accept" && presence !== "cancel" && presence !== "unavailable") {
    throw new Error(`${TEST_PRESENCE_VARIABLE} must be accept, cancel or unavailable, not ${presence}`);
  }
  PRESENCE_PROVIDERS.touchId = fakeTouchId(presence);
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
