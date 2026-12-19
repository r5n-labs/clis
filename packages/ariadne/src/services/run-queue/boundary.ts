import { Exit } from "@r5n/cli-core";
import { haltIfInterrupted } from "../interrupts";
import { skippedReason } from "./actions";
import { bare, entryOf, patch, type Queue, record, recordWithStage } from "./drive";
import { reasonOf } from "./git";
import { readLease } from "./lease";
import type { Lease } from "./lease-schema";

export async function withinTask(queue: Queue, id: string, step: () => Promise<void>): Promise<void> {
  try {
    await step();
  } catch (error) {
    if (!(error instanceof Exit)) throw error;
    await haltIfInterrupted();
    await skipAfterError(queue, id, error);
  }
}

export async function startWithinTask(queue: Queue, id: string, start: () => Promise<void>): Promise<void> {
  queue.driving.add(id);
  try {
    await withinTask(queue, id, start);
  } finally {
    queue.driving.delete(id);
  }
}

async function skipAfterError(queue: Queue, id: string, error: Exit): Promise<void> {
  queue.picked.add(id);
  if (queue.current === id) queue.current = null;
  const cause = reasonOf(error);
  const skipped = skippedLease(queue, id, cause);
  if (skipped === null) return record(queue, bare(id, "skipped", cause));
  await recordWithStage(queue, entryOf(queue, skipped, null));
}

function skippedLease(queue: Queue, id: string, cause: string): Lease | null {
  try {
    const lease = readLease(queue.paths, id);
    if (lease === null) return null;
    return patch(queue, id, { action: null, reason: skippedReason(cause, lease.worktree), state: "skipped" });
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}
