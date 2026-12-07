import type { SinkName } from "../config/alerts";

export const ALERT_REASONS = {
  "alert-undelivered": "an alert waited over an hour for a sink",
  "runner-crash-loop": "a runner kept exiting and Hydra stopped restarting it",
  "runner-down": "a runner that should be running was not, and Hydra tried to start it again",
  "runner-offline": "a runner process is running but GitHub shows it offline",
  "sink-stopped": "an alert sink stopped after a refusal",
  test: "a test alert",
} as const;

export type AlertReason = keyof typeof ALERT_REASONS;

export type Alert = { detail?: string; profile?: string; reason: AlertReason; runner?: string };

export type Delivery =
  | { exitCode?: number; messageId?: string; outcome: "delivered"; status?: number }
  | { detail: string; outcome: "failed"; retryAfterMs?: number; status?: number }
  | { detail: string; outcome: "stopped"; status: number };

export type AlertSink = {
  describe: string;
  name: SinkName;
  send(text: string): Promise<Delivery>;
  signature(): string;
};

export type Clock = { now(): number; sleep(ms: number): Promise<void> };

export const SYSTEM_CLOCK: Clock = { now: () => Date.now(), sleep: (ms) => Bun.sleep(ms) };

export function isAlertReason(value: string): value is AlertReason {
  return Object.hasOwn(ALERT_REASONS, value);
}
