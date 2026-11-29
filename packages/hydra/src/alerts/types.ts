import type { SinkName } from "../config/alerts";

export const ALERT_REASONS = {
  "alert-undelivered": "an alert waited over an hour for a sink",
  "anchor-drift": "the loaded pf anchor differs from the rendered one",
  "disk-pressure": "free disk space left the normal state",
  "driver-unavailable": "a driver check failed",
  "foreign-guest": "a guest Hydra did not create",
  "foreign-network": "a guest network Hydra did not create",
  "foreign-runner": "a runner registration Hydra did not mint",
  "foreign-scale-set": "a scale set Hydra did not create",
  "guard-drift": "runner group or organisation policy changed",
  "guard-failed": "the guard could not read GitHub three times in a row",
  "host-daemon-unreachable": "the host daemon did not answer",
  "host-listener": "a host listener outside the known list",
  "native-verify-failed": "a native slot failed its verification",
  "pool-degraded": "a pool is degraded",
  "pool-unavailable": "a pool is unavailable",
  "reconcile-failed": "reconcile failed three times in a row",
  "registration-refused": "GitHub refused to delete a runner registration",
  "runner-outdated": "the runner version is older than 30 days",
  "runner-update-required": "a runner exited asking for a newer version",
  "session-conflict": "a scale set session stayed in conflict",
  "sink-stopped": "an alert sink stopped after a refusal",
  "slot-quarantined": "a slot was quarantined",
  "slot-undestroyed": "a slot's guest could not be destroyed",
  test: "a test alert",
  "unknown-message": "a scale set message of an unknown type",
  "world-writable": "a new world-writable directory",
} as const;

export type AlertReason = keyof typeof ALERT_REASONS;

export type Alert = { detail?: string; pool?: string; reason: AlertReason; repository?: string; slot?: string };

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
