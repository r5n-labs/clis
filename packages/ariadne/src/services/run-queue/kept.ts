import { existsSync } from "node:fs";
import { Exit } from "@r5n/cli-core";
import { type Held, keptReason, resetReason } from "./actions";
import type { Lease } from "./lease-schema";
import { registrationLocked } from "./registrations";
import type { Kept } from "./report-schema";
import { changedPaths } from "./worktree";

export type KeptContext = { root: string; kept: Kept[] };
export type ResetTask = Pick<Lease, "task" | "branch" | "worktree">;

export function keep(context: Pick<KeptContext, "kept">, worktree: string, reason: string): void {
  if (context.kept.some((entry) => entry.worktree === worktree)) return;
  context.kept.push({ reason, worktree });
}

export async function keepRefused(
  context: KeptContext,
  worktree: string,
  refusal: string,
  reset: ResetTask | null = null,
): Promise<string | null> {
  if (!existsSync(worktree)) {
    keep(context, worktree, refusal);
    return null;
  }
  const held: Held = { locked: await registrationLocked(context.root, worktree), paths: await heldPaths(worktree) };
  if (reset !== null && held.paths !== null && held.paths.length > 0) {
    const reason = resetReason(reset, held.paths);
    keep(context, worktree, reason);
    return reason;
  }
  keep(context, worktree, keptReason(refusal, held, worktree, context.root));
  return null;
}

async function heldPaths(worktree: string): Promise<string[] | null> {
  try {
    return await changedPaths(worktree);
  } catch (error) {
    if (error instanceof Exit) return null;
    throw error;
  }
}
