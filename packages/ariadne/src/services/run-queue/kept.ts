import { resolve } from "node:path";
import { Exit } from "@r5n/cli-core";
import { type Held, keptReason, resetReason } from "./actions";
import { taskGit } from "./git";
import type { Lease } from "./lease-schema";
import { canonical } from "./paths";
import type { Kept } from "./report-schema";
import { changedPaths } from "./worktree";

export type KeptContext = { root: string; kept: Kept[] };
export type ResetTask = Pick<Lease, "task" | "branch" | "worktree">;

const WORKTREE_LINE = "worktree ";
const LOCKED_LINE = "locked";
const REFUSED = "git worktree remove refused";

export function keep(context: Pick<KeptContext, "kept">, worktree: string, reason: string): void {
  if (context.kept.some((entry) => entry.worktree === worktree)) return;
  context.kept.push({ reason, worktree });
}

export async function keepRefused(
  context: KeptContext,
  worktree: string,
  refusal: string | null,
  reset: ResetTask | null = null,
): Promise<string | null> {
  const held: Held = { locked: await worktreeLocked(context.root, worktree), paths: await heldPaths(worktree) };
  if (reset !== null && held.paths !== null && held.paths.length > 0) {
    const reason = resetReason(reset, held.paths);
    keep(context, worktree, reason);
    return reason;
  }
  keep(context, worktree, keptReason(refusal ?? REFUSED, held, worktree, context.root));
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

async function worktreeLocked(root: string, worktree: string): Promise<boolean> {
  let listing: string;
  try {
    listing = (await taskGit(root, ["worktree", "list", "--porcelain"])).stdout;
  } catch (error) {
    if (error instanceof Exit) return false;
    throw error;
  }
  const wanted = pathKey(worktree);
  const names = (line: string): boolean =>
    line.startsWith(WORKTREE_LINE) && pathKey(line.slice(WORKTREE_LINE.length)) === wanted;
  const locks = (line: string): boolean => line === LOCKED_LINE || line.startsWith(`${LOCKED_LINE} `);
  return listing
    .split("\n\n")
    .map((block) => block.split("\n"))
    .some((lines) => lines.some(locks) && lines.some(names));
}

function pathKey(path: string): string {
  try {
    return canonical(path);
  } catch {
    return resolve(path);
  }
}
